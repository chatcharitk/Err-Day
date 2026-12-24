/**
 * Sign-in for AI apps (/api/mcp) — a small OAuth 2.1 server for the owner.
 *
 *   app → /api/mcp            401, points at /.well-known/oauth-protected-resource
 *   app → /api/mcp/register   gets a client id (nothing is stored)
 *   owner → /admin/ai?…       signs in as usual and presses "อนุญาต" → one-time code
 *   app → /api/mcp/token      code + PKCE verifier → access + refresh token
 *
 * Apps have no secret, so what keeps codes safe is that they are only ever sent
 * to the addresses in APPS below, and only work with the app's PKCE verifier.
 * Tokens are stored as SHA-256. Every request re-checks that the grant is on and
 * the user is still an active OWNER.
 */
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { prisma } from "@/lib/prisma";
import type { CurrentAdmin } from "@/lib/admin-auth";

const CODE_MS = 5 * 60_000;
export const ACCESS_SECONDS = 3600;
const REFRESH_MS = 90 * 86_400_000;
/** A refresh token sent again this soon is a retry (the answer got lost), not theft. */
const REFRESH_RETRY_MS = 60_000;

export const SCOPE = "salon";

/** The only places a sign-in may return to. Add an app here to support it. */
const APPS: { name: string; host: string; match: (u: URL) => boolean }[] = [
  {
    name: "Claude", host: "claude.ai",
    match: u => u.protocol === "https:" && !u.port && (u.hostname === "claude.ai" || u.hostname === "claude.com") && u.pathname === "/api/mcp/auth_callback",
  },
  {
    name: "Claude Code (คอมพิวเตอร์เครื่องนี้)", host: "เครื่องนี้",
    match: u => u.protocol === "http:" && (u.hostname === "localhost" || u.hostname === "127.0.0.1") && u.pathname === "/callback",
  },
];

/** Which known app this return address belongs to, or null. */
export function appFor(redirectUri: unknown): { name: string; host: string } | null {
  if (typeof redirectUri !== "string" || redirectUri.length > 300) return null;
  let u: URL;
  try { u = new URL(redirectUri); } catch { return null; }
  if (u.username || u.password || u.search || u.hash) return null;
  const app = APPS.find(a => a.match(u));
  return app ? { name: app.name, host: app.host } : null;
}

const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");
const secret = (prefix: string) => prefix + randomBytes(32).toString("hex");
const CODE_RE = /^eac_[0-9a-f]{64}$/, ACCESS_RE = /^eat_[0-9a-f]{64}$/, REFRESH_RE = /^ear_[0-9a-f]{64}$/;

export function baseUrl(request: { headers: Headers }): string {
  const host = request.headers.get("x-forwarded-host") ?? request.headers.get("host") ?? "";
  const local = /^(localhost|127\.0\.0\.1)(:\d+)?$/.test(host);
  return `${local ? "http" : "https"}://${host}`;
}
export const resourceUrl = (base: string) => `${base}/api/mcp`;

// ── Asking the owner ────────────────────────────────────────────────────────

export interface AuthRequest {
  clientId: string;
  redirectUri: string;
  challenge: string;
  state: string | null;
}

const one = (v: unknown) => (typeof v === "string" ? v : "");

/** The app's sign-in request, checked. A string = why it is refused. */
export function readAuthRequest(p: Record<string, unknown>, base: string): (AuthRequest & { app: { name: string; host: string } }) | string {
  const app = appFor(p.redirect_uri);
  if (!app) return "ไม่รู้จักแอปที่ขอเชื่อมต่อ ระบบนี้รับเฉพาะ Claude";
  if (one(p.response_type) !== "code") return "คำขอเชื่อมต่อไม่ถูกต้อง (response_type)";
  const clientId = one(p.client_id);
  if (!/^[\w.:/-]{1,200}$/.test(clientId)) return "คำขอเชื่อมต่อไม่ถูกต้อง (client_id)";
  const challenge = one(p.code_challenge);
  if (one(p.code_challenge_method) !== "S256" || !/^[A-Za-z0-9_-]{43}$/.test(challenge)) return "คำขอเชื่อมต่อไม่ถูกต้อง (PKCE)";
  const resource = one(p.resource);
  if (resource && resource.replace(/\/$/, "") !== resourceUrl(base)) return "คำขอนี้เป็นของระบบอื่น ไม่ใช่ err.day";
  const state = one(p.state);
  if (state.length > 2000) return "คำขอเชื่อมต่อไม่ถูกต้อง (state)";
  return { app, clientId, redirectUri: one(p.redirect_uri), challenge, state: state || null };
}

/** Where "no" goes: back to the app, so it stops waiting. */
export function denyUrl(req: AuthRequest, base: string): string {
  const u = new URL(req.redirectUri);
  u.searchParams.set("error", "access_denied");
  if (req.state) u.searchParams.set("state", req.state);
  u.searchParams.set("iss", base);
  return u.toString();
}

/** The owner pressed "อนุญาต": make the grant and the address to send them back to. */
export async function approve(req: AuthRequest & { app: { name: string } }, userId: string, base: string): Promise<{ redirectTo: string; grantId: string }> {
  const code = secret("eac_");
  const { id: grantId } = await prisma.aiGrant.create({
    select: { id: true },
    data: {
      userId, clientId: req.clientId, appName: req.app.name,
      tokens: { create: { hash: sha256(code), kind: "CODE", expiresAt: new Date(Date.now() + CODE_MS), redirectUri: req.redirectUri, challenge: req.challenge } },
    },
  });
  const u = new URL(req.redirectUri);
  u.searchParams.set("code", code);
  if (req.state) u.searchParams.set("state", req.state);
  u.searchParams.set("iss", base);
  return { redirectTo: u.toString(), grantId };
}

// ── Tokens ──────────────────────────────────────────────────────────────────

export class OAuthFail extends Error {
  constructor(public code: "invalid_request" | "invalid_grant" | "unsupported_grant_type" | "invalid_target", message: string) { super(message); }
}

const GRANT_USER = { select: { id: true, username: true, name: true, role: true, isActive: true } } as const;
type GrantRow = { id: string; clientId: string; revokedAt: Date | null; user: CurrentAdmin & { isActive: boolean } };
const usable = (g: GrantRow) => !g.revokedAt && g.user.isActive && g.user.role === "OWNER";

async function issue(grantId: string) {
  const access = secret("eat_"), refresh = secret("ear_");
  const now = Date.now();
  await prisma.$transaction([
    prisma.aiToken.deleteMany({ where: { grantId, expiresAt: { lt: new Date(now) } } }),
    prisma.aiToken.createMany({
      data: [
        { hash: sha256(access), grantId, kind: "ACCESS", expiresAt: new Date(now + ACCESS_SECONDS * 1000) },
        { hash: sha256(refresh), grantId, kind: "REFRESH", expiresAt: new Date(now + REFRESH_MS) },
      ],
    }),
  ]);
  return { access_token: access, token_type: "Bearer", expires_in: ACCESS_SECONDS, refresh_token: refresh, scope: SCOPE };
}

/** POST /api/mcp/token */
export async function exchange(p: URLSearchParams, base: string) {
  const resource = p.get("resource");
  if (resource && resource.replace(/\/$/, "") !== resourceUrl(base)) throw new OAuthFail("invalid_target", "unknown resource");
  const type = p.get("grant_type");
  if (type === "authorization_code") return redeemCode(p);
  if (type === "refresh_token") return refresh(p);
  throw new OAuthFail("unsupported_grant_type", "use authorization_code or refresh_token");
}

async function redeemCode(p: URLSearchParams) {
  const code = p.get("code") ?? "", verifier = p.get("code_verifier") ?? "";
  if (!CODE_RE.test(code)) throw new OAuthFail("invalid_grant", "bad code");
  const hash = sha256(code);
  const row = await prisma.aiToken.findUnique({ where: { hash }, include: { grant: { include: { user: GRANT_USER } } } });
  if (!row || row.kind !== "CODE") throw new OAuthFail("invalid_grant", "bad code");

  const given = createHash("sha256").update(verifier).digest("base64url");
  const pkce = /^[A-Za-z0-9._~-]{43,128}$/.test(verifier) && !!row.challenge
    && given.length === row.challenge.length && timingSafeEqual(Buffer.from(given), Buffer.from(row.challenge));
  if (!pkce || row.grant.clientId !== p.get("client_id") || row.redirectUri !== p.get("redirect_uri")) {
    throw new OAuthFail("invalid_grant", "code does not match this client");
  }
  // One use only. Someone redeeming it twice means it leaked: switch the grant off.
  const taken = await prisma.aiToken.updateMany({ where: { hash, usedAt: null }, data: { usedAt: new Date() } });
  if (!taken.count) {
    await revokeGrant(row.grantId);
    throw new OAuthFail("invalid_grant", "code already used");
  }
  if (row.expiresAt.getTime() <= Date.now() || !usable(row.grant)) throw new OAuthFail("invalid_grant", "code expired");
  await prisma.aiGrant.update({ where: { id: row.grantId }, data: { connectedAt: new Date() } });
  return issue(row.grantId);
}

async function refresh(p: URLSearchParams) {
  const token = p.get("refresh_token") ?? "";
  if (!REFRESH_RE.test(token)) throw new OAuthFail("invalid_grant", "bad refresh token");
  const hash = sha256(token);
  const row = await prisma.aiToken.findUnique({ where: { hash }, include: { grant: { include: { user: GRANT_USER } } } });
  if (!row || row.kind !== "REFRESH" || row.grant.clientId !== p.get("client_id")) throw new OAuthFail("invalid_grant", "bad refresh token");
  if (row.expiresAt.getTime() <= Date.now() || !usable(row.grant)) throw new OAuthFail("invalid_grant", "connection ended");

  const taken = await prisma.aiToken.updateMany({ where: { hash, usedAt: null }, data: { usedAt: new Date() } });
  if (!taken.count) {
    const used = row.usedAt ?? new Date();
    if (Date.now() - used.getTime() > REFRESH_RETRY_MS) {
      await revokeGrant(row.grantId);
      throw new OAuthFail("invalid_grant", "refresh token already used");
    }
  }
  return issue(row.grantId);
}

/** Who is calling /api/mcp, or null. */
export async function authenticate(request: Request): Promise<{ grantId: string; clientId: string; token: string; expiresAt: number; admin: CurrentAdmin } | null> {
  const token = (request.headers.get("authorization") ?? "").match(/^Bearer\s+(\S+)$/i)?.[1] ?? "";
  if (!ACCESS_RE.test(token)) return null;
  const row = await prisma.aiToken.findUnique({ where: { hash: sha256(token) }, include: { grant: { include: { user: GRANT_USER } } } });
  if (!row || row.kind !== "ACCESS" || row.expiresAt.getTime() <= Date.now() || !usable(row.grant)) return null;
  const { id, username, name, role } = row.grant.user;
  return { grantId: row.grantId, clientId: row.grant.clientId, token, expiresAt: Math.floor(row.expiresAt.getTime() / 1000), admin: { id, username, name, role } };
}

// ── Switching off ───────────────────────────────────────────────────────────

export async function revokeGrant(grantId: string) {
  await prisma.$transaction([
    prisma.aiGrant.updateMany({ where: { id: grantId, revokedAt: null }, data: { revokedAt: new Date() } }),
    prisma.aiToken.deleteMany({ where: { grantId } }),
  ]);
}

/** All of a user's AI apps — when their password changes or the account is closed. */
export async function revokeGrantsOf(userId: string) {
  await prisma.$transaction([
    prisma.aiToken.deleteMany({ where: { grant: { userId } } }),
    prisma.aiGrant.updateMany({ where: { userId, revokedAt: null }, data: { revokedAt: new Date() } }),
  ]);
}

/** POST /api/mcp/revoke — the app itself signing out. Unknown tokens are ignored, as the standard asks. */
export async function revokeToken(token: string) {
  if (!ACCESS_RE.test(token) && !REFRESH_RE.test(token)) return;
  const row = await prisma.aiToken.findUnique({ where: { hash: sha256(token) }, select: { grantId: true } });
  if (row) await revokeGrant(row.grantId);
}
