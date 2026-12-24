import { baseUrl, resourceUrl, SCOPE } from "@/lib/mcp/oauth";

/**
 * What /api/mcp is and who signs people in for it (RFC 9728). Served at the
 * root and at /.well-known/oauth-protected-resource/api/mcp — apps try both.
 */
export async function GET(request: Request, { params }: { params: Promise<{ path?: string[] }> }) {
  const path = (await params).path?.join("/") ?? "";
  if (path && path !== "api/mcp") return Response.json({ error: "not_found" }, { status: 404 });
  const base = baseUrl(request);
  return Response.json({
    resource: resourceUrl(base),
    authorization_servers: [base],
    bearer_methods_supported: ["header"],
    scopes_supported: [SCOPE],
    resource_name: "err.day",
  }, { headers: { "Cache-Control": "no-store" } });
}
