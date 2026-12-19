import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/admin-auth";
import { gemini, GEMINI_MODEL } from "@/lib/gemini";

/** GET /api/admin/ai/health — do the Gemini key, credit and model work? (never returns the key) */
export async function GET() {
  const gate = await requireAdmin().catch((e: unknown) => e as Response);
  if (gate instanceof Response) return gate;
  const client = gemini();
  if (!client) return NextResponse.json({ ok: false, keySet: false, error: "GEMINI_API_KEY is not set" });
  try {
    // A real (tiny) request: listing models succeeds even when the credit has run out.
    await client.models.generateContent({ model: GEMINI_MODEL, contents: "Reply with: ok" });
    return NextResponse.json({ ok: true, keySet: true, model: GEMINI_MODEL });
  } catch (e) {
    return NextResponse.json({ ok: false, keySet: true, model: GEMINI_MODEL, error: e instanceof Error ? e.message.slice(0, 400) : "failed" });
  }
}
