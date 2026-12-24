import { baseUrl, exchange, OAuthFail } from "@/lib/mcp/oauth";

const headers = { "Cache-Control": "no-store", Pragma: "no-cache" };

/** POST /api/mcp/token — code → tokens, and refresh (form-encoded, RFC 6749). */
export async function POST(request: Request) {
  try {
    const body = await request.text();
    if (body.length > 10_000) throw new OAuthFail("invalid_request", "too large");
    return Response.json(await exchange(new URLSearchParams(body), baseUrl(request)), { headers });
  } catch (e) {
    if (e instanceof OAuthFail) return Response.json({ error: e.code, error_description: e.message }, { status: 400, headers });
    console.error("[mcp] token failed", e);
    return Response.json({ error: "server_error" }, { status: 500, headers });
  }
}
