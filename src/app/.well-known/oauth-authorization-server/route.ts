import { baseUrl, SCOPE } from "@/lib/mcp/oauth";

/** Where and how an AI app signs in (RFC 8414). */
export async function GET(request: Request) {
  const base = baseUrl(request);
  return Response.json({
    issuer: base,
    authorization_endpoint: `${base}/admin/ai`,
    token_endpoint: `${base}/api/mcp/token`,
    registration_endpoint: `${base}/api/mcp/register`,
    revocation_endpoint: `${base}/api/mcp/revoke`,
    response_types_supported: ["code"],
    response_modes_supported: ["query"],
    grant_types_supported: ["authorization_code", "refresh_token"],
    code_challenge_methods_supported: ["S256"],
    token_endpoint_auth_methods_supported: ["none"],
    revocation_endpoint_auth_methods_supported: ["none"],
    authorization_response_iss_parameter_supported: true,
    scopes_supported: [SCOPE],
  }, { headers: { "Cache-Control": "no-store" } });
}
