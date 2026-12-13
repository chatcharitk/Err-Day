/**
 * Browser-side page crashes, sent by PageCrash, so they show up in the Vercel
 * logs (search "[client-error]"). Public: log a few short fields, store nothing.
 */
const short = (v: unknown, max: number) =>
  typeof v === "string" ? v.replace(/\s+/g, " ").slice(0, max) : "";

export async function POST(request: Request) {
  const raw = await request.text().catch(() => "");
  if (raw.length <= 5_000) {
    try {
      const b = JSON.parse(raw) as Record<string, unknown> | null;
      console.error("[client-error]", short(b?.path, 120), short(b?.name, 60), short(b?.message, 300), short(b?.digest, 40));
    } catch { /* not ours */ }
  }
  return new Response(null, { status: 204 });
}
