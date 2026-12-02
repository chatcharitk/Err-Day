"use client";

import { useEffect, useRef, useState } from "react";
import { Ticket, X, Loader2 } from "lucide-react";
import { couponUntilLabel, couponValueLabel, quoteCoupon, type CouponLine } from "@/lib/coupon-rules";

export interface PosCoupon {
  id:     string;
  status: "usable" | "upcoming" | "used" | "expired" | "void";
  /** Torn in the customer's app a moment ago, waiting to be put on a bill. */
  appUse?: { id: string; at: string } | null;
  campaign: {
    id: string; code: string; name: string; terms?: string | null;
    discountType: string; discountValue: number; maxDiscountSatang: number | null;
    minSpendSatang: number; categories: string[]; serviceIds?: string[]; validUntil: string;
  };
}

const baht = (satang: number) => `฿${(satang / 100).toLocaleString("th-TH")}`;

/** The coupon line to send to /api/pos/sale (the server recomputes its price). */
export function couponSaleLine(coupon: PosCoupon | null, discountSatang: number) {
  if (!coupon || discountSatang <= 0) return [];
  return [{ name: `คูปอง ${coupon.campaign.name}`, price: -discountSatang, qty: 1, couponId: coupon.id, branchServiceId: undefined, redeemPackageId: undefined }];
}

export function couponDiscount(coupon: PosCoupon | null, lines: CouponLine[]) {
  return coupon ? quoteCoupon(coupon.campaign, lines) : null;
}

/**
 * POS coupon box: lists the selected customer's usable coupons, lets the
 * cashier apply one, or type a code the customer gives at the counter.
 * `autoCode`: the booking was made with this code — apply it once on load.
 */
export default function CouponPicker({ phone, lines, value, onChange, autoCode }: {
  phone: string;
  lines: CouponLine[];
  value: PosCoupon | null;
  onChange: (c: PosCoupon | null) => void;
  autoCode?: string | null;
}) {
  const autoDone = useRef(false);
  const [coupons, setCoupons] = useState<PosCoupon[]>([]);
  const [loading, setLoading] = useState(false);
  const [code, setCode] = useState("");
  const [err, setErr] = useState("");
  const cleanPhone = phone.trim();

  useEffect(() => {
    let alive = true;
    // Deferred so the reset isn't a synchronous setState inside the effect body.
    const t = window.setTimeout(() => {
      setErr("");
      if (!cleanPhone) { setCoupons([]); return; }
      setLoading(true);
      fetch(`/api/admin/coupons/customer?phone=${encodeURIComponent(cleanPhone)}`)
        .then(r => r.ok ? r.json() : { coupons: [] })
        .then(d => {
          if (!alive) return;
          const list: PosCoupon[] = d.coupons ?? [];
          setCoupons(list);
          // Booked with a code: put that coupon on the bill straight away.
          if (autoCode && !autoDone.current) {
            autoDone.current = true;
            const held = list.find(c => c.campaign.code === autoCode);
            if (held && (held.status === "usable" || (held.status === "used" && held.appUse))) onChange(held);
            else if (!held) void applyCode(autoCode);
          }
        })
        .catch(() => { if (alive) setCoupons([]); })
        .finally(() => { if (alive) setLoading(false); });
    }, 0);
    return () => { alive = false; window.clearTimeout(t); };
  // Reload only when the customer changes; autoCode is applied once per mount.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cleanPhone]);

  async function applyCode(typed = code) {
    if (!typed.trim()) return;
    setErr(""); setLoading(true);
    try {
      const res = await fetch("/api/admin/coupons/customer", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ phone: cleanPhone, code: typed }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) { setErr(d.error ?? "ใช้โค้ดไม่สำเร็จ"); return; }
      const list: PosCoupon[] = d.coupons ?? [];
      setCoupons(list);
      const got = list.find(c => c.campaign.id === d.campaignId);
      if (got?.status === "usable" || (got?.status === "used" && got.appUse)) onChange(got);
      else if (got) setErr(got.status === "used" ? "ลูกค้าใช้คูปองนี้ไปแล้ว" : "คูปองนี้ใช้ไม่ได้ตอนนี้");
      setCode("");
    } catch { setErr("ใช้โค้ดไม่สำเร็จ"); } finally { setLoading(false); }
  }

  const usable = coupons.filter(c => c.status === "usable" || (c.status === "used" && !!c.appUse));
  const quote = value ? quoteCoupon(value.campaign, lines) : null;

  if (!cleanPhone) {
    return <p className="text-xs flex items-center gap-1.5" style={{ color: "#A08070" }}><Ticket size={13} /> เลือกลูกค้าเพื่อใช้คูปอง</p>;
  }

  return (
    <div className="space-y-2">
      <p className="text-xs font-semibold flex items-center gap-1.5" style={{ color: "#3B2A24" }}>
        <Ticket size={13} /> คูปอง {loading && <Loader2 size={12} className="animate-spin" />}
      </p>
      {value ? (
        <div className="flex items-center gap-2 px-3 py-2 rounded-xl" style={{ background: "#FFF7ED", border: "1.5px solid #FDBA74" }}>
          <div className="flex-1 min-w-0">
            <p className="text-sm font-bold truncate" style={{ color: "#9A3412" }}>{value.campaign.name} · {couponValueLabel(value.campaign)}</p>
            <p className="text-[11px]" style={{ color: quote?.problem ? "#B91C1C" : "#C2410C" }}>
              {quote?.problem ?? `ลด ${baht(quote?.discountSatang ?? 0)}`}
            </p>
            {value.campaign.terms && <p className="text-[10px] mt-0.5 whitespace-pre-line" style={{ color: "#A08070" }}>เงื่อนไข: {value.campaign.terms}</p>}
          </div>
          <button type="button" onClick={() => onChange(null)} className="p-1 rounded-lg" style={{ color: "#9A3412" }} title="เอาคูปองออก">
            <X size={16} />
          </button>
        </div>
      ) : usable.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {usable.map(c => (
            <button key={c.id} type="button" onClick={() => onChange(c)}
              className="text-left px-3 py-1.5 rounded-xl text-xs font-semibold"
              style={{ background: "white", border: "1.5px dashed #FB923C", color: "#9A3412" }}>
              🎟 {c.campaign.name} · {couponValueLabel(c.campaign)}
              <span className="block text-[10px] font-normal" style={{ color: c.appUse ? "#B91C1C" : "#A08070" }}>
                {c.appUse ? `✂ ลูกค้าฉีกในแอปแล้ว ${new Date(c.appUse.at).toLocaleTimeString("th-TH", { timeZone: "Asia/Bangkok", hour: "2-digit", minute: "2-digit" })} · กดเพื่อใส่ในบิลนี้` : couponUntilLabel(c.campaign.validUntil)}
              </span>
            </button>
          ))}
        </div>
      )}
      {!value && (
        <div className="flex gap-1.5">
          <input value={code} onChange={e => setCode(e.target.value.toUpperCase())} placeholder="กรอกโค้ดคูปอง"
            onKeyDown={e => { if (e.key === "Enter") void applyCode(); }}
            className="flex-1 min-w-0 px-3 py-1.5 rounded-lg text-sm uppercase"
            style={{ border: "1px solid #E8D8CC", background: "white" }} />
          <button type="button" onClick={() => void applyCode()} disabled={!code.trim() || loading}
            className="px-3 py-1.5 rounded-lg text-xs font-bold disabled:opacity-40"
            style={{ background: "#C2410C", color: "white" }}>ใช้โค้ด</button>
        </div>
      )}
      {err && <p className="text-[11px]" style={{ color: "#B91C1C" }}>{err}</p>}
    </div>
  );
}
