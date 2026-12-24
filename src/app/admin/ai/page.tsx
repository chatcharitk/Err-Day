import Link from "next/link";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import BrandLogo from "@/components/BrandLogo";
import { getCurrentAdmin } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { baseUrl, denyUrl, readAuthRequest, resourceUrl } from "@/lib/mcp/oauth";
import { READ_TOOLS } from "@/lib/mcp/tools-read";
import { WRITE_TOOLS } from "@/lib/mcp/tools-write";
import { AllowApp, ConnectedApps, CopyAddress } from "./AiConnect";

export const metadata = { title: "สั่งงานผ่าน AI — err.day" };

const TEXT = "#3B2A24", MUTED = "#765D50", BORDER = "#E8D8CC";
const card = { background: "white", border: `1px solid ${BORDER}` };
const when = (d: Date | null) => (d ? d.toLocaleString("th-TH", { timeZone: "Asia/Bangkok", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : null);

/**
 * /admin/ai — the owner's page for AI apps. Opened from the menu it shows how to
 * connect, what is connected and what was done. Opened by an AI app that wants
 * to sign in (with OAuth parameters) it asks the owner to allow it.
 */
export default async function AiPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const me = await getCurrentAdmin();
  if (!me) redirect("/admin/login");
  const sp = await searchParams, base = baseUrl({ headers: await headers() });
  const asking = sp.client_id !== undefined || sp.redirect_uri !== undefined;

  if (me.role !== "OWNER") {
    return <Shell><p className="text-sm" style={{ color: TEXT }}>หน้านี้สำหรับเจ้าของร้านเท่านั้น คุณเข้าระบบในชื่อ {me.name}</p></Shell>;
  }
  if (asking) {
    const req = readAuthRequest(sp, base);
    return (
      <Shell>
        {typeof req === "string"
          ? <p role="alert" className="text-sm" style={{ color: "#991B1B" }}>{req}</p>
          : <AllowApp app={req.app} noUrl={denyUrl(req, base)} who={me.name} params={Object.fromEntries(Object.entries(sp).filter(([, v]) => typeof v === "string")) as Record<string, string>}
              reads={READ_TOOLS.map(t => t.title)} writes={WRITE_TOOLS.map(t => t.title)} />}
      </Shell>
    );
  }

  const [grants, actions] = await Promise.all([
    prisma.aiGrant.findMany({ where: { revokedAt: null, connectedAt: { not: null } }, orderBy: { connectedAt: "desc" }, include: { user: { select: { name: true } } } }),
    prisma.aiAction.findMany({ orderBy: { createdAt: "desc" }, take: 30, select: { id: true, tool: true, ok: true, result: true, createdAt: true, grant: { select: { appName: true } } } }),
  ]);
  const titles = new Map(WRITE_TOOLS.map(t => [t.name, t.title]));

  return (
    <Shell back={sp.from === "m" ? "/admin/m" : "/admin"}>
      <h1 className="text-lg font-semibold" style={{ color: TEXT }}>สั่งงานผ่าน AI</h1>
      <p className="mt-1 text-sm" style={{ color: MUTED }}>คุยกับ Claude บนมือถือหรือคอม แล้วให้ดูข้อมูลร้านหรือลงคิวแทนคุณได้</p>

      <section className="mt-5 rounded-2xl p-4" style={card}>
        <h2 className="text-sm font-semibold" style={{ color: TEXT }}>วิธีเชื่อมต่อ</h2>
        <ol className="mt-2 space-y-2 text-sm list-decimal pl-5" style={{ color: TEXT }}>
          <li>เปิด <a href="https://claude.ai/customize/connectors" target="_blank" rel="noopener noreferrer" className="underline font-medium" style={{ color: "#8B1D24" }}>หน้า Connectors ของ Claude</a> แล้วกด Add และเลือก Add custom connector</li>
          <li>วางที่อยู่นี้ แล้วกด Continue และ Add <CopyAddress url={resourceUrl(base)} /></li>
          <li>กด Connect เข้าระบบแอดมินด้วยบัญชีเจ้าของร้าน แล้วกดอนุญาต</li>
        </ol>
        <p className="mt-3 text-xs" style={{ color: MUTED }}>ทำครั้งเดียว แอป Claude บนมือถือที่ใช้บัญชีเดียวกันจะใช้ได้ด้วย</p>
      </section>

      <section className="mt-4 rounded-2xl p-4" style={card}>
        <h2 className="text-sm font-semibold" style={{ color: TEXT }}>ที่เชื่อมต่ออยู่</h2>
        <ConnectedApps apps={grants.map(g => ({ id: g.id, name: g.appName, who: g.user.name, since: when(g.connectedAt)!, used: when(g.lastUsedAt) }))} />
      </section>

      <section className="mt-4 rounded-2xl p-4" style={card}>
        <h2 className="text-sm font-semibold" style={{ color: TEXT }}>สิ่งที่ AI ทำล่าสุด</h2>
        {actions.length === 0
          ? <p className="mt-2 text-sm" style={{ color: MUTED }}>ยังไม่มีรายการ</p>
          : (
            <ul className="mt-1 divide-y" style={{ borderColor: BORDER }}>
              {actions.map(a => (
                <li key={a.id} className="py-2.5 text-sm" style={{ color: TEXT, borderColor: BORDER }}>
                  <div className="flex justify-between gap-3">
                    <span className="font-medium">{titles.get(a.tool) ?? a.tool}{a.ok ? "" : " (ไม่สำเร็จ)"}</span>
                    <span className="shrink-0 text-xs pt-0.5" style={{ color: MUTED }}>{when(a.createdAt)}</span>
                  </div>
                  <p className="text-xs mt-0.5 break-words" style={{ color: MUTED }}>{a.ok ? summary(a.result) : a.result.split(" — ")[0]}</p>
                </li>
              ))}
            </ul>
          )}
      </section>
    </Shell>
  );
}

/** One line out of a tool's stored result. */
function summary(result: string): string {
  try {
    const r = JSON.parse(result) as Record<string, unknown>, b = (r.booking ?? r) as Record<string, unknown>;
    const out = [r.message, b.customer ?? b.staff ?? b.vendor ?? b.who, b.service ?? b.category, b.branch ?? (r.to ? `${r.from} → ${r.to}` : null), b.date, b.time,
      typeof b.baht === "number" ? `${b.baht.toLocaleString("th-TH")} บาท` : null, typeof r.confirmed === "number" ? `${r.confirmed} คิว` : null];
    return out.filter(Boolean).join(" · ") || "เรียบร้อย";
  } catch { return "เรียบร้อย"; } // long results are stored cut off
}

function Shell({ children, back }: { children: React.ReactNode; back?: string }) {
  return (
    <main className="min-h-screen px-4 py-6" style={{ background: "#FDF7F2" }}>
      <div className="max-w-xl mx-auto">
        {back
          ? <Link href={back} prefetch={false} className="inline-flex items-center gap-1.5 py-2 mb-2 text-sm" style={{ color: MUTED }}><ArrowLeft size={16} /> หน้าแอดมิน</Link>
          : <div className="flex justify-center my-6"><BrandLogo size="xl" /></div>}
        {children}
      </div>
    </main>
  );
}
