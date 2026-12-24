import { after } from "next/server";
import { runAsAdmin } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { authenticate, baseUrl, SCOPE } from "@/lib/mcp/oauth";
import { mcp } from "@/lib/mcp/server";

export const maxDuration = 60;

/**
 * /api/mcp — the address the owner adds in Claude ("custom connector") to run
 * the salon by talking to an AI. Sign-in: lib/mcp/oauth.ts. Tools: lib/mcp.
 */
async function handle(request: Request) {
  const who = await authenticate(request);
  if (!who) {
    const sent = request.headers.has("authorization");
    return Response.json({ error: sent ? "invalid_token" : "unauthorized" }, {
      status: 401,
      headers: {
        "Cache-Control": "no-store",
        "WWW-Authenticate": `Bearer ${sent ? 'error="invalid_token", ' : ""}resource_metadata="${baseUrl(request)}/.well-known/oauth-protected-resource/api/mcp", scope="${SCOPE}"`,
      },
    });
  }
  after(() => prisma.aiGrant.updateMany({
    where: { id: who.grantId, OR: [{ lastUsedAt: null }, { lastUsedAt: { lt: new Date(Date.now() - 60_000) } }] },
    data: { lastUsedAt: new Date() },
  }));
  return runAsAdmin(who.admin, () => mcp.fetch(request, {
    authInfo: { token: who.token, clientId: who.clientId, scopes: [SCOPE], expiresAt: who.expiresAt, extra: { grantId: who.grantId, actor: who.admin.username } },
  }));
}

export { handle as GET, handle as POST, handle as DELETE };
