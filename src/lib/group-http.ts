import { NextResponse } from "next/server";
import { GroupError } from "@/lib/group-booking";
import { verifyLineAccessToken, type VerifiedLineProfile } from "@/lib/line-auth";

/** Runs a group-booking handler and turns its problems into a bilingual JSON error. */
export async function groupHandler(run: () => Promise<unknown>) {
  try {
    return NextResponse.json(await run());
  } catch (e) {
    if (e instanceof GroupError) return NextResponse.json({ error: e.code, message: { th: e.th, en: e.en } }, { status: e.status });
    console.error("[group-booking]", e);
    return NextResponse.json({ error: "server", message: { th: "เกิดข้อผิดพลาด กรุณาลองใหม่อีกครั้ง", en: "Something went wrong. Please try again." } }, { status: 500 });
  }
}

/** The LINE account behind the request, checked with LINE itself (header x-line-token). */
export async function requireLine(request: Request): Promise<VerifiedLineProfile> {
  const profile = await verifyLineAccessToken(request.headers.get("x-line-token"));
  if (!profile) throw new GroupError("line", "กรุณาเข้าสู่ระบบด้วย LINE อีกครั้ง", "Please sign in with LINE again.", 401);
  return profile;
}

export async function readBody(request: Request): Promise<Record<string, unknown>> {
  const body = await request.json().catch(() => null);
  if (!body || typeof body !== "object") throw new GroupError("invalid", "ข้อมูลไม่ครบ", "Missing information.");
  return body as Record<string, unknown>;
}
