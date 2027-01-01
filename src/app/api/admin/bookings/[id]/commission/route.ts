import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/admin-auth";
import { commissionView, replaceHandSet, saveCommission } from "@/lib/commission";

type Params = { params: Promise<{ id: string }> };

export async function GET(_req: Request, { params }: Params) {
  const gate = await requireAdmin().catch((e: unknown) => e as Response);
  if (gate instanceof Response) return gate;
  const view = await commissionView((await params).id);
  return view ? NextResponse.json(view) : NextResponse.json({ error: "ไม่พบคิวนี้" }, { status: 404 });
}

/** Body: { lines, cheers? } from the editor, or { replaceServiceId } to accept the new service's rate over a hand-set amount. */
export async function PUT(request: Request, { params }: Params) {
  const gate = await requireAdmin().catch((e: unknown) => e as Response);
  if (gate instanceof Response) return gate;
  const { id } = await params;
  try {
    const body = await request.json();
    if (typeof body?.replaceServiceId === "string") await replaceHandSet(id, body.replaceServiceId, gate.username);
    else await saveCommission(id, body?.lines, gate.username, body?.cheers);
    return NextResponse.json(await commissionView(id));
  } catch (e) {
    const known = e instanceof Error && /[ก-๙]/.test(e.message);
    if (!known) console.error("[commission] save failed", e);
    return NextResponse.json({ error: known ? (e as Error).message : "บันทึกค่าคอมไม่สำเร็จ" }, { status: 400 });
  }
}
