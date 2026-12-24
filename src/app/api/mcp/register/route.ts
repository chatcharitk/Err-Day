import { randomBytes } from "node:crypto";
import { appFor } from "@/lib/mcp/oauth";

/**
 * POST /api/mcp/register — an AI app introduces itself (RFC 7591) and gets a
 * client id. Nothing is stored: the id is only a label, and a sign-in can only
 * return to the apps listed in lib/mcp/oauth.ts whoever is asking.
 */
export async function POST(request: Request) {
  const b = await request.json().catch(() => null) as Record<string, unknown> | null;
  const uris = Array.isArray(b?.redirect_uris) ? b.redirect_uris as unknown[] : [];
  if (!uris.length || uris.length > 10 || !uris.every(u => appFor(u))) {
    return Response.json({ error: "invalid_redirect_uri", error_description: "This server only accepts sign-ins from Claude." }, { status: 400, headers: { "Cache-Control": "no-store" } });
  }
  return Response.json({
    client_id: "errday-" + randomBytes(12).toString("hex"),
    client_id_issued_at: Math.floor(Date.now() / 1000),
    ...(typeof b?.client_name === "string" ? { client_name: b.client_name.slice(0, 100) } : {}),
    redirect_uris: uris,
    grant_types: ["authorization_code", "refresh_token"],
    response_types: ["code"],
    token_endpoint_auth_method: "none",
  }, { status: 201, headers: { "Cache-Control": "no-store" } });
}
