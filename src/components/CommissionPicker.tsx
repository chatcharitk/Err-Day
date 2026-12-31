"use client";

import { HandCoins } from "lucide-react";
import { saleLine, splitEqually } from "@/lib/commission-rules";

/** A cart row that earns ค่าคอม. `item` = its place in the cart (and in the sale's items). */
interface Row { key: string; item: number; name: string; amountSatang: number }
export interface CommissionPicks {
  /** Cart row → who did it. [] = no commission. Missing = the booking's own stylist. */
  by: Record<string, string[]>;
  /** Work it out from the bill even though the booking has a hand-typed amount. */
  recalc: boolean;
}
export const NO_PICKS: CommissionPicks = { by: {}, recalc: false };

export function commissionRows(
  cart: { id: string; name: string; basePrice: number; qty: number; isCustom?: boolean; prepaid?: unknown }[],
  services: { id: string; serviceId: string; service: { commissionSatang?: number } }[],
  addons: { id: string; commissionSatang?: number }[],
): Row[] {
  return cart.flatMap((i, item) => {
    const bs = services.find(s => s.id === i.id.split("__")[0]);
    const addon = addons.find(a => `addon-${a.id}` === i.id);
    const line = saleLine({
      name: i.name, price: i.basePrice, qty: i.qty, prepaid: !!i.prepaid,
      custom: !!i.isCustom && !i.id.startsWith("prefill-"),
      rateSatang: bs?.service.commissionSatang ?? addon?.commissionSatang ?? 0,
    });
    return line ? [{ key: i.id, item, name: i.qty > 1 ? `${i.name} ×${i.qty}` : i.name, amountSatang: line.amountSatang }] : [];
  });
}

export const commissionPayload = (rows: Row[], v: CommissionPicks) => ({
  ...(v.recalc ? { recalc: true } : {}),
  picks: rows.filter(r => v.by[r.key]).map(r => ({ item: r.item, staffIds: v.by[r.key] })),
});

const baht = (satang: number) => `฿${(satang / 100).toLocaleString("th-TH")}`;

/** "ใครทำ?" at checkout: each paid piece of work on the bill, shared equally by the people tapped. */
export default function CommissionPicker({ lines, staff, primaryStaffId, handSetSatang, value, onChange }: {
  lines: Row[];
  staff: { id: string; name: string }[];
  primaryStaffId: string | null;
  handSetSatang: number | null;
  value: CommissionPicks;
  onChange: (next: CommissionPicks) => void;
}) {
  const locked = handSetSatang != null && !value.recalc;
  if (lines.length === 0 && !locked) return null;
  return (
    <div className="mb-3 rounded-xl px-3 py-2.5" style={{ border: "1px solid #D6BCAE", background: "#FFF8F4" }}>
      <p className="text-xs font-semibold flex items-center gap-1.5 mb-1.5" style={{ color: "#8B1D24" }}>
        <HandCoins size={14} aria-hidden="true" /> ค่าคอม — ใครทำ? (แตะได้หลายคน = แบ่งเท่ากัน)
      </p>
      {locked ? (
        <p className="text-xs" style={{ color: "#3B2A24" }}>
          คิวนี้มีคนกรอกค่าคอมไว้เอง {baht(handSetSatang)} จะใช้ยอดนี้{" "}
          <button type="button" onClick={() => onChange({ ...value, recalc: true })} className="underline font-semibold py-1" style={{ color: "#8B1D24" }}>
            คิดใหม่จากบิล
          </button>
        </p>
      ) : lines.map(l => {
        const ids = value.by[l.key] ?? (primaryStaffId ? [primaryStaffId] : null);
        const shares = splitEqually(l.amountSatang, ids ?? []);
        const set = (next: string[]) => onChange({ ...value, by: { ...value.by, [l.key]: next } });
        return (
          <div key={l.key} className="mb-2 last:mb-0">
            <p className="text-[11px] mb-1 flex justify-between gap-2" style={{ color: "#3B2A24" }}>
              <span className="min-w-0">{l.name}</span><b>{ids?.length === 0 ? "ไม่คิดค่าคอม" : baht(l.amountSatang)}</b>
            </p>
            <div className="flex flex-wrap gap-1.5">
              {staff.map(s => {
                const mine = shares.find(x => x.staffId === s.id);
                return (
                  <button key={s.id} type="button" aria-pressed={!!mine}
                    onClick={() => set(mine ? (ids ?? []).filter(x => x !== s.id) : [...(ids ?? []), s.id])}
                    className="px-2.5 py-1 rounded-full text-xs font-medium"
                    style={mine ? { background: "#8B1D24", color: "white" } : { background: "white", color: "#5C4A42", border: "1px solid #D6BCAE" }}>
                    {s.name}{mine && shares.length > 1 ? ` ${baht(mine.amountSatang)}` : ""}
                  </button>
                );
              })}
              <button type="button" aria-pressed={ids?.length === 0} onClick={() => set([])}
                className="px-2.5 py-1 rounded-full text-xs"
                style={ids?.length === 0 ? { background: "#5C4A42", color: "white" } : { color: "#765D50", border: "1px dashed #D6BCAE" }}>
                ไม่คิด
              </button>
            </div>
            {!ids && <p className="text-[11px] mt-1" style={{ color: "#B45309" }}>ยังไม่ได้เลือกช่าง — ค่าคอมจะยังไม่เข้าใคร</p>}
          </div>
        );
      })}
    </div>
  );
}
