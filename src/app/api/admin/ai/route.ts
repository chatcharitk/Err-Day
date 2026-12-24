import { NextResponse } from "next/server";
import { ownerSessionIsLive, requireOwner } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { approve, baseUrl, readAuthRequest, revokeGrant } from "@/lib/mcp/oauth";

/** Only from our own page: another site must not be able to press the button for the owner. */
function fromHere(request: Request) {
  const origin = request.headers.get("origin");
  return !!origin && origin === baseUrl(request);
}

/** POST /api/admin/ai — the owner allows an AI app. Body = the app's sign-in request. */
export async function POST(request: Request) {
  const me = await requireOwner().catch((e: unknown) => e as Response);
  if (me instanceof Response) return me;
  if (!fromHere(request)) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const body = await request.json().catch(() => null) as Record<string, unknown> | null;
  const base = baseUrl(request);
  const req = readAuthRequest(body ?? {}, base);
  if (typeof req === "string") return NextResponse.json({ error: req }, { status: 400 });
  const { redirectTo, grantId } = await approve(req, me.id, base);
  // Checked after the grant exists: a password change ends the login first and
  // cuts the grants second, so a login that just ended cannot leave one behind.
  if (!(await ownerSessionIsLive())) {
    await revokeGrant(grantId);
    return NextResponse.json({ error: "กรุณาเข้าสู่ระบบใหม่" }, { status: 401 });
  }
  return NextResponse.json({ redirectTo });
}

/** DELETE /api/admin/ai?id=… — disconnect an AI app at once. */
export async function DELETE(request: Request) {
  const me = await requireOwner().catch((e: unknown) => e as Response);
  if (me instanceof Response) return me;
  if (!fromHere(request)) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const id = new URL(request.url).searchParams.get("id") ?? "";
  const grant = await prisma.aiGrant.findUnique({ where: { id }, select: { id: true } });
  if (!grant) return NextResponse.json({ error: "ไม่พบการเชื่อมต่อนี้" }, { status: 404 });
  await revokeGrant(id);
  return NextResponse.json({ ok: true });
}
