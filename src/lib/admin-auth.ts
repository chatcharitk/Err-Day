/**
 * Admin authentication helpers.
 *
 *   • Sessions are stored in the AdminSession table and identified by an
 *     opaque random token kept in a `admin_session` httpOnly cookie.
 *   • verifyPassword / hashPassword wrap bcryptjs.
 *   • getCurrentAdmin reads the cookie, looks up the session, returns the
 *     AdminUser or null. Used by middleware-style helpers and server pages.
 */

import { prisma } from "@/lib/prisma";
import bcrypt from "bcryptjs";
import { cookies } from "next/headers";
import { randomBytes } from "crypto";
import { AsyncLocalStorage } from "node:async_hooks";
import type { AdminRole } from "@/generated/prisma/client";

export const ADMIN_COOKIE = "admin_session";
const SESSION_TTL_DAYS    = 30;

export async function hashPassword(plain: string): Promise<string> {
  return bcrypt.hash(plain, 10);
}

export async function verifyPassword(plain: string, hash: string): Promise<boolean> {
  return bcrypt.compare(plain, hash);
}

function generateToken(): string {
  return randomBytes(32).toString("hex");
}

/**
 * Create a new session for the user, set the cookie, and return the token.
 * The cookie is httpOnly + sameSite=lax so it survives normal navigations
 * but isn't exposed to JS.
 */
export async function createSession(userId: string): Promise<string> {
  const token     = generateToken();
  const expiresAt = new Date(Date.now() + SESSION_TTL_DAYS * 24 * 60 * 60 * 1000);

  await prisma.adminSession.create({ data: { userId, token, expiresAt } });

  const c = await cookies();
  c.set(ADMIN_COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure:   process.env.NODE_ENV === "production",
    expires:  expiresAt,
    path:     "/",
  });

  return token;
}

/** Delete the session record + clear the cookie. */
export async function destroySession(): Promise<void> {
  const c = await cookies();
  const token = c.get(ADMIN_COOKIE)?.value;
  if (token) {
    await prisma.adminSession.deleteMany({ where: { token } });
    adminCache.delete(token);
    validTokens.delete(token);
  }
  c.delete(ADMIN_COOKIE);
}

export interface CurrentAdmin {
  id:       string;
  username: string;
  name:     string;
  role:     AdminRole;
}

// Set only by /api/mcp, after it has checked the AI app's own token.
const actingAdmin = new AsyncLocalStorage<CurrentAdmin>();

/** Run `fn` as this admin: every getCurrentAdmin / requireAdmin inside it answers with them. */
export function runAsAdmin<T>(admin: CurrentAdmin, fn: () => T): T {
  return actingAdmin.run(admin, fn);
}

/**
 * Returns the current admin (if logged in & session valid), else null.
 * Server-component / route-handler safe.
 */
// Tiny in-memory cache (per Lambda instance) — admin sessions don't change
// often and a 30s TTL avoids hitting the DB on every page render.
const adminCache = new Map<string, { value: CurrentAdmin | null; expires: number }>();
const ADMIN_CACHE_MS = 120_000;

export async function getCurrentAdmin(): Promise<CurrentAdmin | null> {
  const acting = actingAdmin.getStore();
  if (acting) return acting;

  const c = await cookies();
  const token = c.get(ADMIN_COOKIE)?.value;
  if (!token) return null;

  const cached = adminCache.get(token);
  if (cached && cached.expires > Date.now()) return cached.value;

  const session = await prisma.adminSession.findUnique({
    where:  { token },
    select: {
      expiresAt: true,
      user: { select: { id: true, username: true, name: true, role: true, isActive: true } },
    },
  });
  let value: CurrentAdmin | null = null;
  if (session && session.expiresAt >= new Date() && session.user.isActive) {
    value = {
      id:       session.user.id,
      username: session.user.username,
      name:     session.user.name,
      role:     session.user.role,
    };
  }
  adminCache.set(token, { value, expires: Date.now() + ADMIN_CACHE_MS });
  // Keep cache small
  if (adminCache.size > 100) {
    const oldest = Array.from(adminCache.entries()).sort((a, b) => a[1].expires - b[1].expires)[0];
    if (oldest) adminCache.delete(oldest[0]);
  }
  return value;
}

// Tokens the proxy has just confirmed. Only good answers are kept, so a login
// works at once; a removed session or disabled user stops within a minute.
const validTokens = new Map<string, number>();
const VALID_TOKEN_MS = 60_000;

/** Is this cookie value a live session of an active admin? Used by proxy.ts. */
export async function isValidSessionToken(token: string): Promise<boolean> {
  // Our tokens are 64 hex characters; anything else never reaches the database.
  if (!/^[0-9a-f]{64}$/.test(token)) return false;

  const now = Date.now();
  if ((validTokens.get(token) ?? 0) > now) return true;
  validTokens.delete(token);

  const session = await prisma.adminSession.findUnique({
    where: { token },
    select: { expiresAt: true, user: { select: { isActive: true } } },
  });
  if (!session || session.expiresAt.getTime() <= now || !session.user.isActive) return false;

  if (validTokens.size > 100) validTokens.clear();
  validTokens.set(token, Math.min(now + VALID_TOKEN_MS, session.expiresAt.getTime()));
  return true;
}

/**
 * Is this request's own login still a live owner session right now? Asks the
 * database, never the caches above: for grants that outlive the login itself.
 */
export async function ownerSessionIsLive(): Promise<boolean> {
  const token = (await cookies()).get(ADMIN_COOKIE)?.value;
  if (!token) return false;
  const s = await prisma.adminSession.findUnique({
    where: { token }, select: { expiresAt: true, user: { select: { isActive: true, role: true } } },
  });
  return !!s && s.expiresAt.getTime() > Date.now() && s.user.isActive && s.user.role === "OWNER";
}

/** Throw-style guard for API routes that require an authenticated admin. */
export async function requireAdmin(): Promise<CurrentAdmin> {
  const me = await getCurrentAdmin();
  if (!me) throw new Response("Unauthorized", { status: 401 });
  return me;
}

/** Throw-style guard for OWNER-only API routes. */
export async function requireOwner(): Promise<CurrentAdmin> {
  const me = await requireAdmin();
  if (me.role !== "OWNER") throw new Response("Forbidden", { status: 403 });
  return me;
}
