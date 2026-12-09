"use client";

import { useEffect, useState } from "react";

interface Quota {
  name:       string;
  valueLabel: string;
  validFrom:  string;
  validUntil: string;
  dailyLimit: number | null;
  days:       { date: string; booked: number }[];
}
type Checked = { key: string } & ({ ok: true; q: Quota } | { ok: false; error: string });

const thDate = (ymd: string) =>
  new Date(ymd + "T12:00:00Z").toLocaleDateString("th-TH", { day: "numeric", month: "short", timeZone: "UTC" });

/**
 * Staff creating a booking for a customer who has a special code. The code goes
 * with the booking (POST /api/bookings couponCode) and is checked there; this
 * only shows early what the code is and whether the chosen day still has a slot.
 */
export default function CouponCodeField({
  branchId, serviceId, date, value, onChange,
}: {
  branchId:  string;
  serviceId: string;
  date:      string;
  value:     string;
  onChange:  (code: string) => void;
}) {
  const [open, setOpen]       = useState(!!value);
  const [checked, setChecked] = useState<Checked | null>(null);
  const key = value && serviceId ? `${value}|${branchId}|${serviceId}` : "";

  useEffect(() => {
    if (!key) return;
    const t = setTimeout(async () => {
      const qs = new URLSearchParams({ code: value, branchId, serviceId });
      const res = await fetch(`/api/coupons/quota?${qs}`).catch(() => null);
      const d = res ? await res.json().catch(() => ({})) : {};
      setChecked(res?.ok ? { key, ok: true, q: d as Quota } : { key, ok: false, error: d.error ?? "ตรวจโค้ดไม่สำเร็จ" });
    }, 350);
    return () => clearTimeout(t);
    // value / branchId / serviceId are all inside key
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  if (!open) {
    return (
      <button type="button" onClick={() => setOpen(true)}
        className="text-xs font-medium underline underline-offset-2" style={{ color: "#6D28D9" }}>
        🎁 ลูกค้ามีโค้ดสิทธิ์พิเศษ?
      </button>
    );
  }

  const c = checked && checked.key === key ? checked : null;
  let dayNote: { text: string; bad: boolean } | null = null;
  if (c?.ok) {
    const q = c.q;
    if (date < q.validFrom || date > q.validUntil) {
      dayNote = { text: `ใช้ได้เฉพาะ ${thDate(q.validFrom)} – ${thDate(q.validUntil)} — เปลี่ยนวันก่อน`, bad: true };
    } else if (q.dailyLimit != null) {
      const booked = q.days.find(d => d.date === date)?.booked ?? 0;
      const left = q.dailyLimit - booked;
      dayNote = left > 0
        ? { text: `วันที่เลือกเหลือ ${left}/${q.dailyLimit} สิทธิ์`, bad: false }
        : { text: `สิทธิ์ของวันที่เลือกเต็มแล้ว (${q.dailyLimit}/${q.dailyLimit})`, bad: true };
    }
  }

  return (
    <div className="rounded-xl px-3 py-2.5 space-y-1.5" style={{ background: "#F5F3FF" }}>
      <div className="flex items-center justify-between">
        <label className="text-[10px] uppercase tracking-widest" style={{ color: "#6D28D9" }}>🎁 โค้ดสิทธิ์พิเศษ</label>
        <button type="button" onClick={() => { onChange(""); setOpen(false); }}
          className="text-[11px] opacity-60 hover:opacity-100" style={{ color: "#5B21B6" }}>ไม่ใช้โค้ด</button>
      </div>
      <input value={value} placeholder="เช่น FREEFLOW"
        onChange={e => onChange(e.target.value.toUpperCase().replace(/\s+/g, ""))}
        className="w-full px-3 py-2 rounded-lg border bg-white text-sm font-semibold tracking-wide focus:outline-none"
        style={{ borderColor: "#C4B5FD", color: "#3B2A24" }} />
      {value && !serviceId && <p className="text-[11px]" style={{ color: "#5B21B6" }}>เลือกบริการก่อน แล้วจะตรวจโค้ดให้</p>}
      {c && !c.ok && <p className="text-[11px] text-red-600">{c.error}</p>}
      {c?.ok && (
        <p className="text-[11px]" style={{ color: "#5B21B6" }}>
          ✓ {c.q.name} · {c.q.valueLabel}
          {dayNote && <span className={dayNote.bad ? " text-red-600" : ""}> · {dayNote.text}</span>}
        </p>
      )}
      {value && <p className="text-[10px] opacity-70" style={{ color: "#5B21B6" }}>ส่วนลดของโค้ดจะหักจากราคาตอนบันทึก · 1 คน 1 สิทธิ์ · คิดเงินที่ POS</p>}
    </div>
  );
}
