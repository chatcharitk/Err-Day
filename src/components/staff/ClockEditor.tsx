"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { BORDER, MUTED, PRIMARY, TEXT, WARN, hm, inputCls, send } from "./ui";

const REASONS = ["ลืมสแกน", "สแกนผิดเวลา", "เครื่องมีปัญหา"];

interface Target { staffId: string; date: string; clockIn: string | null; clockOut: string | null }

/** Clock-in / clock-out form for one day. Colours are inline: the payroll pages style bare buttons themselves. */
export function ClockForm({ target, today, onClose }: { target: Target; today: string; onClose: () => void }) {
  const router = useRouter();
  const [inAt, setIn] = useState(target.clockIn ? hm(target.clockIn) : "");
  const [outAt, setOut] = useState(target.clockOut ? hm(target.clockOut) : "");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  const save = async () => {
    setBusy(true); setErr("");
    const e = await send("/api/admin/attendance", "PUT", {
      staffId: target.staffId, date: target.date, clockIn: inAt, clockOut: outAt, reason,
    });
    setBusy(false);
    if (e) { setErr(e); return; }
    onClose();
    router.refresh();
  };

  const st = { borderColor: BORDER, color: TEXT };
  const chip = (on: boolean) => ({ border: `1px solid ${on ? PRIMARY : BORDER}`, background: "white", color: on ? PRIMARY : TEXT });
  return (
    <div className="space-y-2.5 rounded-xl p-3 text-left" style={{ background: "#FDF8F3", border: `1px solid ${BORDER}` }}>
      <div className="grid grid-cols-2 gap-3">
        <label className="block text-xs" style={{ color: MUTED }}>เวลาเข้า
          <input type="time" value={inAt} onChange={e => setIn(e.target.value)} className={`${inputCls} mt-1`} style={st} />
        </label>
        <label className="block text-xs" style={{ color: MUTED }}>เวลาออก
          <input type="time" value={outAt} onChange={e => setOut(e.target.value)} className={`${inputCls} mt-1`} style={st} />
        </label>
      </div>
      {target.date === today && !target.clockOut && (
        <p className="text-xs" style={{ color: MUTED }}>ยังไม่เลิกงาน เว้นเวลาออกไว้ได้ พนักงานสแกนออกตามปกติ</p>
      )}
      <div className="flex flex-wrap gap-2">
        {REASONS.map(r => (
          <button key={r} type="button" onClick={() => setReason(r)} className="h-9 px-3 rounded-full text-xs" style={chip(reason === r)}>{r}</button>
        ))}
      </div>
      <input value={reason} onChange={e => setReason(e.target.value)} maxLength={200} placeholder="เหตุผลที่แก้" aria-label="เหตุผลที่แก้" className={inputCls} style={st} />
      {err && <p role="alert" className="text-sm" style={{ color: WARN }}>{err}</p>}
      <div className="flex gap-2">
        <button type="button" onClick={save} disabled={busy || !inAt} className="h-11 px-5 rounded-lg text-sm font-medium disabled:opacity-50"
          style={{ background: PRIMARY, border: `1px solid ${PRIMARY}`, color: "white" }}>{busy ? "กำลังบันทึก…" : "บันทึก"}</button>
        <button type="button" onClick={onClose} className="h-11 px-4 rounded-lg text-sm" style={{ background: "transparent", border: "1px solid transparent", color: MUTED }}>ยกเลิก</button>
      </div>
    </div>
  );
}

/** "แก้เวลา" button that opens the form in place (attendance table). */
export default function ClockEditor({ target, today }: { target: Target; today: string }) {
  const [open, setOpen] = useState(false);
  return open
    ? <div className="mt-2 min-w-60"><ClockForm target={target} today={today} onClose={() => setOpen(false)} /></div>
    : <button type="button" onClick={() => setOpen(true)} className="block print:hidden underline" style={{ background: "none", border: 0, padding: "6px 0", minHeight: 36, fontSize: 13, color: PRIMARY }}>
        {target.clockIn ? "แก้เวลา" : "ใส่เวลา"}
      </button>;
}
