"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Check, Copy, Loader2 } from "lucide-react";

const PRIMARY = "#8B1D24", TEXT = "#3B2A24", MUTED = "#765D50", BORDER = "#E8D8CC";

export function CopyAddress({ url }: { url: string }) {
  const [done, setDone] = useState(false);
  return (
    <span className="mt-1.5 flex items-center gap-2 rounded-xl pl-3 pr-1 py-1" style={{ background: "#FBF5F0", border: `1px solid ${BORDER}` }}>
      <code className="flex-1 min-w-0 break-all text-xs" style={{ color: TEXT }}>{url}</code>
      <button type="button" className="shrink-0 inline-flex items-center gap-1 px-3 h-9 rounded-lg text-xs font-medium" style={{ color: PRIMARY }}
        onClick={() => navigator.clipboard.writeText(url).then(() => { setDone(true); setTimeout(() => setDone(false), 2000); }).catch(() => {})}>
        {done ? <Check size={14} /> : <Copy size={14} />} {done ? "คัดลอกแล้ว" : "คัดลอก"}
      </button>
    </span>
  );
}

/** The question an AI app's sign-in asks the owner. */
export function AllowApp({ app, noUrl, who, params, reads, writes }: {
  app: { name: string; host: string }; noUrl: string; who: string; params: Record<string, string>; reads: string[]; writes: string[];
}) {
  const [state, setState] = useState<"ask" | "busy" | "sent">("ask");
  const [error, setError] = useState("");

  async function allow() {
    setState("busy"); setError("");
    try {
      const res = await fetch("/api/admin/ai", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(params) });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.redirectTo) { setError(data.error ?? "ทำไม่สำเร็จ ลองใหม่อีกครั้ง"); setState("ask"); return; }
      setState("sent");
      window.location.assign(data.redirectTo);
    } catch { setError("ต่อระบบไม่ได้ ลองใหม่อีกครั้ง"); setState("ask"); }
  }

  if (state === "sent") return <p className="text-center text-sm" style={{ color: TEXT }}>อนุญาตแล้ว กำลังกลับไปที่ {app.name}</p>;
  return (
    <section className="rounded-2xl p-5 bg-white" style={{ border: `1px solid ${BORDER}` }}>
      <h1 className="text-lg font-semibold" style={{ color: TEXT }}>ให้ {app.name} ทำงานในระบบร้านไหม</h1>
      <p className="mt-1 text-sm" style={{ color: MUTED }}>จะส่งสิทธิ์กลับไปที่ <b style={{ color: TEXT }}>{app.host}</b> ในชื่อ {who}</p>

      <h2 className="mt-4 text-sm font-semibold" style={{ color: TEXT }}>ดูได้</h2>
      <p className="mt-0.5 text-sm" style={{ color: TEXT }}>{reads.join(", ")}</p>
      <h2 className="mt-3 text-sm font-semibold" style={{ color: TEXT }}>ทำแทนได้</h2>
      <p className="mt-0.5 text-sm" style={{ color: TEXT }}>{writes.join(", ")}</p>
      <p className="mt-1 text-xs" style={{ color: MUTED }}>การลงคิว เลื่อน ยืนยัน และยกเลิก จะส่ง LINE ถึงลูกค้าตามปกติ</p>
      <h2 className="mt-3 text-sm font-semibold" style={{ color: TEXT }}>ทำไม่ได้</h2>
      <p className="mt-0.5 text-sm" style={{ color: TEXT }}>คิดเงิน คืนเงิน ออกใบเสร็จ ลบข้อมูล แก้ราคา และจ่ายเงินพนักงาน</p>

      <p className="mt-4 rounded-xl px-3 py-2.5 text-sm" style={{ background: "#FEF6E7", color: "#7A4B00" }}>
        กดอนุญาตเฉพาะเมื่อคุณเป็นคนเริ่มเชื่อมต่อเองเมื่อครู่นี้ ถ้ามีคนส่งลิงก์นี้มาให้ ให้ปิดหน้านี้
      </p>
      {error && <p role="alert" className="mt-3 text-sm" style={{ color: "#991B1B" }}>{error}</p>}
      <div className="mt-4 flex gap-2">
        <a href={noUrl} className="flex-1 h-12 rounded-xl text-sm font-medium inline-flex items-center justify-center" style={{ border: `1px solid ${BORDER}`, color: TEXT }}>ไม่อนุญาต</a>
        <button type="button" onClick={allow} disabled={state === "busy"} className="flex-1 h-12 rounded-xl text-sm font-semibold text-white inline-flex items-center justify-center gap-2 disabled:opacity-60" style={{ background: PRIMARY }}>
          {state === "busy" && <Loader2 size={16} className="animate-spin" />} อนุญาต
        </button>
      </div>
    </section>
  );
}

export function ConnectedApps({ apps }: { apps: { id: string; name: string; who: string; since: string; used: string | null }[] }) {
  const router = useRouter();
  const [asking, setAsking] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  if (!apps.length) return <p className="mt-2 text-sm" style={{ color: MUTED }}>ยังไม่ได้เชื่อมต่อ</p>;

  async function cut(id: string) {
    setBusy(true); setError("");
    const res = await fetch(`/api/admin/ai?id=${encodeURIComponent(id)}`, { method: "DELETE" }).catch(() => null);
    setBusy(false); setAsking(null);
    if (res?.ok) router.refresh(); else setError("ตัดการเชื่อมต่อไม่สำเร็จ ลองใหม่อีกครั้ง");
  }

  return (
    <>
      <ul className="mt-1 divide-y">
        {apps.map(a => (
          <li key={a.id} className="py-3 flex items-center justify-between gap-3" style={{ borderColor: BORDER }}>
            <div className="min-w-0">
              <p className="text-sm font-medium" style={{ color: TEXT }}>{a.name}</p>
              <p className="text-xs mt-0.5" style={{ color: MUTED }}>{a.who} เชื่อมเมื่อ {a.since} · {a.used ? `ใช้ล่าสุด ${a.used}` : "ยังไม่ได้ใช้"}</p>
            </div>
            <button type="button" disabled={busy} onClick={() => (asking === a.id ? cut(a.id) : setAsking(a.id))}
              className="shrink-0 h-10 px-3 rounded-lg text-xs font-medium disabled:opacity-60"
              style={asking === a.id ? { background: "#991B1B", color: "white" } : { border: "1px solid #FECACA", color: "#991B1B" }}>
              {asking === a.id ? "ยืนยันตัดการเชื่อมต่อ" : "ตัดการเชื่อมต่อ"}
            </button>
          </li>
        ))}
      </ul>
      {error && <p role="alert" className="mt-1 text-sm" style={{ color: "#991B1B" }}>{error}</p>}
      <p className="mt-2 text-xs" style={{ color: MUTED }}>ถ้าเปลี่ยนรหัสผ่านแอดมิน การเชื่อมต่อของบัญชีนั้นจะถูกตัดทั้งหมด</p>
    </>
  );
}
