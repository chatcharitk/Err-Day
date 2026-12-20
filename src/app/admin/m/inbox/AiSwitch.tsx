"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Sparkles } from "lucide-react";

/** Shows whether AI drafting is on; only the owner can flip it. */
export default function AiSwitch({ on, canToggle }: { on: boolean; canToggle: boolean }) {
  const router = useRouter();
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState("");
  const [refreshing, startRefresh] = useTransition();
  const busy = saving || refreshing;

  async function toggle() {
    setSaving(true); setErr("");
    try {
      const res = await fetch("/api/admin/inbox/ai", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ on: !on }) });
      if (!res.ok) { setErr("บันทึกไม่สำเร็จ"); return; }
      startRefresh(() => router.refresh());
    } catch {
      setErr("บันทึกไม่สำเร็จ");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="flex items-center gap-3 px-4 py-3" style={{ borderBottom: "1px solid #E8D8CC", background: on ? "#F0FDF4" : "white" }}>
      <Sparkles size={18} style={{ color: on ? "#166534" : "#A08070" }} />
      <div className="flex-1 min-w-0">
        <p className="text-sm font-semibold" style={{ color: "#3B2A24" }}>AI ช่วยร่างคำตอบ: {on ? "เปิดอยู่" : "ปิดอยู่"}</p>
        <p className="text-[11px]" style={{ color: err ? "#B91C1C" : "#765D50" }}>
          {err || (on ? "ข้อความใหม่จะให้ AI ร่างให้ (มีค่าใช้จ่าย) · คุณกดส่งเอง" : "ไม่เสียค่า AI · แชทยังเข้าและตอบเองได้")}
          {!canToggle && " · เจ้าของเท่านั้นที่เปิด/ปิดได้"}
        </p>
      </div>
      <button type="button" role="switch" aria-checked={on} aria-label="เปิด/ปิด AI ช่วยร่าง" onClick={() => void toggle()} disabled={!canToggle || busy}
        className="relative w-12 h-7 rounded-full shrink-0 transition-colors disabled:opacity-50" style={{ background: on ? "#16A34A" : "#D6C7BC" }}>
        <span className="absolute top-0.5 left-0.5 w-6 h-6 rounded-full bg-white shadow transition-transform" style={{ transform: on ? "translateX(20px)" : "none" }} />
      </button>
    </div>
  );
}
