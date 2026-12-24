import { revokeToken } from "@/lib/mcp/oauth";

/** POST /api/mcp/revoke — an app signs itself out (RFC 7009). */
export async function POST(request: Request) {
  const body = await request.text();
  if (body.length < 10_000) await revokeToken(new URLSearchParams(body).get("token") ?? "");
  return new Response(null, { status: 200, headers: { "Cache-Control": "no-store" } });
}
