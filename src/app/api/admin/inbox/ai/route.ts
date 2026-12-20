import { NextResponse } from "next/server";
import { requireOwner } from "@/lib/admin-auth";
import { setAiDrafts } from "@/lib/ai-drafts";

/** PUT /api/admin/inbox/ai { on: boolean } — owner switches AI drafts on or off. */
export async function PUT(request: Request) {
  const gate = await requireOwner().catch((e: unknown) => e as Response);
  if (gate instanceof Response) return gate;
  const b = await request.json().catch(() => null) as { on?: unknown } | null;
  if (typeof b?.on !== "boolean") return NextResponse.json({ error: "ข้อมูลไม่ถูกต้อง" }, { status: 400 });
  await setAiDrafts(b.on, gate.username);
  return NextResponse.json({ ok: true, on: b.on });
}
