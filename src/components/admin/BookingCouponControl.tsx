"use client";

import { useState } from "react";
import CouponBadge, { type BookingCoupon } from "@/components/CouponBadge";

export interface CouponChange {
  coupon:        BookingCoupon | null;
  totalPrice:    number;
  internalNotes: string | null;
}

/**
 * On an existing booking: shows the special code it uses, or lets staff enter
 * one for the customer (FREEFLOW, JINNIE100 …). Same rules as the customer
 * typing it online — /api/admin/bookings/[id]/coupon checks them and takes the
 * discount off the saved price. `canEdit` false (paid / cancelled) = view only.
 */
export default function BookingCouponControl({
  bookingId, coupon, canEdit, onChange,
}: {
  bookingId: string;
  coupon:    BookingCoupon | null | undefined;
  canEdit:   boolean;
  onChange:  (c: CouponChange) => void;
}) {
  const [open, setOpen]   = useState(false);
  const [code, setCode]   = useState("");
  const [busy, setBusy]   = useState(false);
  const [error, setError] = useState("");

  async function send(method: "POST" | "DELETE") {
    setBusy(true);
    setError("");
    const res = await fetch(`/api/admin/bookings/${bookingId}/coupon`, {
      method,
      headers: { "Content-Type": "application/json" },
      ...(method === "POST" ? { body: JSON.stringify({ code }) } : {}),
    });
    const d = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) { setError(d.error ?? "ไม่สำเร็จ ลองใหม่อีกครั้ง"); return; }
    setOpen(false);
    setCode("");
    onChange({ coupon: d.coupon, totalPrice: d.totalPrice, internalNotes: d.internalNotes ?? null });
  }

  if (coupon) {
    return (
      <div className="px-3 py-2 rounded-xl text-xs" style={{ background: "#F5F3FF", color: "#5B21B6" }}>
        <div className="flex items-center gap-2">
          <CouponBadge coupon={coupon} size="md" />
          <span className="flex-1 min-w-0 truncate">ใช้สิทธิ์พิเศษ · {coupon.name}</span>
          {canEdit && (
            <button type="button" disabled={busy}
              onClick={() => { if (confirm(`เอาโค้ด ${coupon.code} ออกจากคิวนี้?\nราคาจะกลับเป็นเหมือนก่อนใส่โค้ด และสิทธิ์จะคืนให้ลูกค้า`)) send("DELETE"); }}
              className="flex-shrink-0 underline opacity-70 hover:opacity-100 disabled:opacity-40">
              {busy ? "กำลังเอาออก…" : "เอาโค้ดออก"}
            </button>
          )}
        </div>
        {error && <p className="mt-1.5 text-red-600">{error}</p>}
      </div>
    );
  }

  if (!canEdit) return null;

  if (!open) {
    return (
      <button type="button" onClick={() => setOpen(true)}
        className="w-full px-3 py-2 rounded-xl text-xs font-medium text-left border border-dashed"
        style={{ borderColor: "#C4B5FD", color: "#5B21B6", background: "white" }}>
        🎁 ลูกค้ามีโค้ดสิทธิ์พิเศษ? ใส่โค้ดให้ลูกค้า
      </button>
    );
  }

  return (
    <div className="px-3 py-2.5 rounded-xl text-xs space-y-2" style={{ background: "#F5F3FF", color: "#5B21B6" }}>
      <p className="font-semibold">🎁 ใส่โค้ดสิทธิ์พิเศษให้ลูกค้า</p>
      <div className="flex gap-2">
        <input value={code} autoFocus placeholder="เช่น FREEFLOW"
          onChange={e => { setCode(e.target.value.toUpperCase().replace(/\s+/g, "")); setError(""); }}
          onKeyDown={e => { if (e.key === "Enter") { e.preventDefault(); if (code) send("POST"); } }}
          className="flex-1 min-w-0 px-3 py-2 rounded-lg border bg-white text-sm font-semibold tracking-wide focus:outline-none"
          style={{ borderColor: "#C4B5FD", color: "#3B2A24" }} />
        <button type="button" disabled={!code || busy} onClick={() => send("POST")}
          className="px-3 py-2 rounded-lg font-semibold text-white disabled:opacity-40"
          style={{ background: "#6D28D9" }}>
          {busy ? "กำลังตรวจ…" : "ใช้โค้ด"}
        </button>
        <button type="button" onClick={() => { setOpen(false); setCode(""); setError(""); }}
          className="px-2 opacity-60 hover:opacity-100">ยกเลิก</button>
      </div>
      {error
        ? <p className="text-red-600">{error}</p>
        : <p className="opacity-75">ใช้กฎเดียวกับลูกค้าจองเอง — โควตาต่อวัน, 1 คน 1 สิทธิ์ · ส่วนลดจะหักจากราคาคิวนี้ทันที</p>}
    </div>
  );
}
