"use client";

import { useCallback, useEffect, useState } from "react";
import { Plus, X } from "lucide-react";
import { percentCommission, rescaleShares, splitEqually, totalOf, COMMISSION_PERCENT, type CommissionLineInput } from "@/lib/commission-rules";

interface Cheer { id?: string; serviceId: string; staffId: string; amountSatang: number; label: string }
interface Rate { id: string; label: string; rateSatang: number }
interface View {
  lines: CommissionLineInput[];
  staff: { id: string; name: string }[];
  primaryStaffId: string | null;
  paidStaffIds: string[];
  services: Rate[];
  addons: Rate[];
  cheers: Cheer[];
  cheerServices: Rate[];
}
const baht = (satang: number) => `฿${(satang / 100).toLocaleString("th-TH")}`;
const satang = (text: string) => Math.max(0, Math.round((Number(text) || 0) * 100));
// Marked important: the payroll page styles every input, button and p on it.
const field = "rounded-lg! border! border-[#E8D8CC]! bg-white! px-2! py-1.5! m-0! min-h-0! text-sm! text-[#3B2A24]!";
const link = "border-0! bg-transparent! min-h-0!";

/**
 * ค่าคอม of one booking: a line per piece of work, each shared by the people who
 * did it. `reloadKey` changes when the booking's service or stylist changes.
 */
export default function CommissionEditor({ bookingId, reloadKey, onSaved, onDirty }: {
  bookingId: string; reloadKey?: string; onSaved?: (totalSatang: number) => void;
  /** Told when there are edits not saved yet, so a surrounding form can stop before losing them. */
  onDirty?: (dirty: boolean) => void;
}) {
  const [view, setView] = useState<View | null>(null);
  const [lines, setLines] = useState<CommissionLineInput[]>([]);
  const [cheers, setCheers] = useState<Cheer[]>([]);
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const [add, setAdd] = useState<{ /** "service:id", "addon:id", "cheer:id", or "" to type it in */ pick: string; label: string; price: string } | null>(null);
  const url = `/api/admin/bookings/${bookingId}/commission`;

  const show = useCallback((v: View) => { setView(v); setLines(v.lines); setCheers(v.cheers); setDirty(false); }, []);
  useEffect(() => {
    let live = true;
    fetch(url).then(r => r.ok ? r.json() : Promise.reject()).then(v => { if (live) show(v); })
      .catch(() => { if (live) setNote({ ok: false, text: "โหลดค่าคอมไม่สำเร็จ กรุณาเปิดใหม่" }); });
    return () => { live = false; };
  }, [url, reloadKey, show]);

  useEffect(() => { onDirty?.(dirty); }, [dirty, onDirty]);

  if (!view) return <p className="text-xs py-2" style={{ color: note ? "#B91C1C" : "#765D50" }}>{note?.text ?? "กำลังโหลดค่าคอม…"}</p>;

  const nameOf = (id: string) => view.staff.find(s => s.id === id)?.name ?? "?";
  /** Shares as shown: none saved = the booking's stylist gets it all. */
  const shown = (l: CommissionLineInput) => l.shares.length ? l.shares : view.primaryStaffId ? [{ staffId: view.primaryStaffId, amountSatang: l.amountSatang }] : [];
  const change = (i: number, next: Partial<CommissionLineInput>) => {
    setLines(ls => ls.map((l, n) => n === i ? { ...l, ...next } : l)); setDirty(true); setNote(null);
  };
  const people = lines.flatMap(shown).reduce((m, s) => m.set(s.staffId, (m.get(s.staffId) ?? 0) + s.amountSatang), new Map<string, number>());
  for (const c of cheers) people.set(c.staffId, (people.get(c.staffId) ?? 0) + c.amountSatang);
  const nobody = lines.filter(l => shown(l).length === 0);
  const uneven = lines.find(l => totalOf(shown(l)) !== l.amountSatang && shown(l).length > 0);
  const touchesPaid = [...people.keys(), ...view.lines.flatMap(shown).map(s => s.staffId), ...view.cheers.map(c => c.staffId)].filter((id, i, a) => a.indexOf(id) === i && view.paidStaffIds.includes(id));

  const save = async () => {
    if (uneven) { setNote({ ok: false, text: `"${uneven.label}" แบ่งแล้วยอดรวมไม่ตรงกับค่าคอม ${baht(uneven.amountSatang)}` }); return; }
    const noCheerer = cheers.find(c => !c.staffId);
    if (noCheerer) { setNote({ ok: false, text: `เลือกคนที่ได้ค่าเชียร์ "${noCheerer.label}" ก่อน` }); return; }
    setBusy(true); setNote(null);
    try {
      const res = await fetch(url, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ lines, cheers: cheers.map(({ id, serviceId, staffId }) => ({ id, serviceId, staffId })) }) });
      const data = await res.json();
      if (!res.ok) { setNote({ ok: false, text: data.error ?? "บันทึกไม่สำเร็จ" }); return; }
      show(data);
      setNote({ ok: true, text: "บันทึกค่าคอมแล้ว" });
      onSaved?.(totalOf(data.lines));
    } catch { setNote({ ok: false, text: "บันทึกไม่สำเร็จ กรุณาลองใหม่" }); } finally { setBusy(false); }
  };
  const addLine = () => {
    if (!add) return;
    const [kind, id] = add.pick.split(":");
    const cheer = kind === "cheer" && view.cheerServices.find(s => s.id === id);
    if (cheer) {
      setCheers(cs => [...cs, { serviceId: cheer.id, label: cheer.label, amountSatang: cheer.rateSatang, staffId: view.primaryStaffId ?? "" }]);
      setAdd(null); setDirty(true); setNote(null);
      return;
    }
    const svc = (kind === "addon" ? view.addons : view.services).find(s => s.id === id);
    const price = satang(add.price);
    if (!svc && (!add.label.trim() || price <= 0)) { setNote({ ok: false, text: "ใส่ชื่องานและราคาก่อน" }); return; }
    setLines(ls => [...ls, svc
      ? { label: svc.label, serviceId: kind === "addon" ? null : svc.id, addonId: kind === "addon" ? svc.id : null, priceSatang: 0, quantity: 1, amountSatang: svc.rateSatang, basis: "RATE", shares: [] }
      : { label: add.label.trim(), serviceId: null, addonId: null, priceSatang: price, quantity: 1, amountSatang: percentCommission(price), basis: "PERCENT", shares: [] }]);
    setAdd(null); setDirty(true); setNote(null);
  };

  return (
    <div className="text-left text-[#3B2A24]">
      <div className="flex justify-between text-sm font-semibold mb-1"><span>ค่าคอมของบิลนี้</span><span>{baht(totalOf(lines) + totalOf(cheers))}</span></div>
      {lines.length + cheers.length === 0 && <p className="text-xs py-1 text-[#765D50]">ยังไม่มีรายการที่ได้ค่าคอม</p>}
      {lines.map((l, i) => {
        const parts = shown(l);
        return (
          <div key={i} className="py-2.5 border-t border-[#F0E4D8]">
            <div className="flex items-start gap-2">
              <div className="flex-1 min-w-0">
                <p className="text-sm m-0!">{l.label}{l.quantity > 1 ? ` ×${l.quantity}` : ""}</p>
                <p className="text-[11px] m-0! text-[#765D50]">
                  {l.priceSatang > 0 ? `ราคา ${baht(l.priceSatang)} · ` : ""}
                  {l.basis === "RATE" ? "เรตบริการ" : l.basis === "PERCENT" ? `${COMMISSION_PERCENT}% ของราคา` : "แก้ยอดเอง"}
                </p>
              </div>
              <span className="text-sm pt-1">฿</span>
              <input type="number" min={0} step="1" inputMode="decimal" aria-label={`ค่าคอม ${l.label}`} className={`${field} w-20! text-right!`}
                value={l.amountSatang / 100} onFocus={e => e.target.select()}
                onChange={e => { const amountSatang = satang(e.target.value); change(i, { amountSatang, basis: "MANUAL", shares: rescaleShares(l.shares, amountSatang) }); }} />
              <button type="button" aria-label={`ลบ ${l.label}`} onClick={() => { setLines(ls => ls.filter((_, n) => n !== i)); setDirty(true); setNote(null); }} className={`${link} p-1.5! text-[#765D50]!`}><X size={16} /></button>
            </div>
            <div className="flex flex-wrap gap-1.5 mt-2">
              {view.staff.map(s => {
                const on = parts.some(p => p.staffId === s.id);
                return (
                  <button key={s.id} type="button" aria-pressed={on}
                    onClick={() => change(i, { shares: splitEqually(l.amountSatang, on ? parts.filter(p => p.staffId !== s.id).map(p => p.staffId) : [...parts.map(p => p.staffId), s.id]) })}
                    className="px-3! py-1.5! min-h-0! rounded-full! text-xs! font-medium"
                    style={on ? { background: "#8B1D24", color: "white" } : { background: "white", color: "#5C4A42", border: "1px solid #D6BCAE" }}>
                    {s.name}
                  </button>
                );
              })}
            </div>
            {parts.length > 1 && (
              <div className="flex flex-wrap gap-x-4 gap-y-1.5 mt-2">
                {parts.map((p, n) => (
                  <label key={p.staffId} className="text-xs! flex! items-center gap-1.5">{nameOf(p.staffId)} ฿
                    <input type="number" min={0} step="1" inputMode="decimal" className={`${field} w-20! text-right!`} value={p.amountSatang / 100} onFocus={e => e.target.select()}
                      onChange={e => {
                        // Two people: the other one gets the rest, so the total always matches.
                        const mine = parts.length === 2 ? Math.min(l.amountSatang, satang(e.target.value)) : satang(e.target.value);
                        change(i, { shares: parts.map((x, k) => ({ staffId: x.staffId, amountSatang: k === n ? mine : parts.length === 2 ? l.amountSatang - mine : x.amountSatang })) });
                      }} />
                  </label>
                ))}
                {totalOf(parts) !== l.amountSatang && <span className="text-xs text-[#B91C1C] self-center">รวม {baht(totalOf(parts))} ต้องเป็น {baht(l.amountSatang)}</span>}
              </div>
            )}
          </div>
        );
      })}
      {cheers.map((c, i) => (
        <div key={c.serviceId} className="py-2.5 border-t border-[#F0E4D8]">
          <div className="flex items-start gap-2">
            <div className="flex-1 min-w-0">
              <p className="text-sm m-0!">{c.label}</p>
              <p className="text-[11px] m-0! text-[#765D50]">ค่าเชียร์ · ได้คนเดียว</p>
            </div>
            <span className="text-sm pt-1 tabular-nums">{baht(c.amountSatang)}</span>
            <button type="button" aria-label={`ลบค่าเชียร์ ${c.label}`} onClick={() => { setCheers(cs => cs.filter((_, n) => n !== i)); setDirty(true); setNote(null); }} className={`${link} p-1.5! text-[#765D50]!`}><X size={16} /></button>
          </div>
          <div className="flex flex-wrap gap-1.5 mt-2">
            {view.staff.map(s => {
              const on = c.staffId === s.id;
              return (
                <button key={s.id} type="button" aria-pressed={on}
                  onClick={() => { setCheers(cs => cs.map((x, n) => n === i ? { ...x, staffId: s.id } : x)); setDirty(true); setNote(null); }}
                  className="px-3! py-1.5! min-h-0! rounded-full! text-xs! font-medium"
                  style={on ? { background: "#8B1D24", color: "white" } : { background: "white", color: "#5C4A42", border: "1px solid #D6BCAE" }}>
                  {s.name}
                </button>
              );
            })}
          </div>
        </div>
      ))}
      {add ? (
        <div className="py-2.5 border-t border-[#F0E4D8] flex flex-wrap gap-2">
          <select aria-label="เลือกงาน" className={`${field} w-full!`} value={add.pick} onChange={e => setAdd({ ...add, pick: e.target.value })}>
            <option value="">พิมพ์เอง (คิด {COMMISSION_PERCENT}% ของราคา)</option>
            {([["cheer", "ทรีตเมนต์ (ค่าเชียร์)", view.cheerServices.filter(s => !cheers.some(c => c.serviceId === s.id))], ["addon", "บริการเสริม", view.addons], ["service", "งานอื่น", view.services]] as const)
              .filter(([, , list]) => list.length > 0)
              .map(([kind, title, list]) => (
                <optgroup key={kind} label={title}>
                  {list.map(s => <option key={s.id} value={`${kind}:${s.id}`}>{s.label} · {baht(s.rateSatang)}</option>)}
                </optgroup>
              ))}
          </select>
          {!add.pick && <>
            <input aria-label="ชื่องาน" placeholder="ชื่องาน เช่น ดัดผม" className={`${field} flex-1 w-auto! min-w-[120px]!`} value={add.label} onChange={e => setAdd({ ...add, label: e.target.value })} />
            <input aria-label="ราคา (บาท)" placeholder="ราคา" type="number" min={0} className={`${field} w-24!`} value={add.price} onChange={e => setAdd({ ...add, price: e.target.value })} />
          </>}
          <button type="button" onClick={addLine} className="px-4! py-1.5! min-h-0! rounded-lg! text-sm! font-medium bg-[#3B2A24]! text-white!">เพิ่ม</button>
          <button type="button" onClick={() => setAdd(null)} className={`${link} px-3! py-1.5! text-sm! text-[#765D50]!`}>ยกเลิก</button>
        </div>
      ) : (
        <button type="button" onClick={() => setAdd({ pick: "", label: "", price: "" })} className={`${link} flex items-center gap-1 px-0! py-2! text-xs! font-medium text-[#8B1D24]!`}><Plus size={14} aria-hidden="true" /> เพิ่มงาน</button>
      )}
      {people.size > 0 && (
        <p className="text-xs border-t border-[#F0E4D8] pt-2">แต่ละคนได้: {[...people].map(([id, v]) => `${nameOf(id)} ${baht(v)}`).join(" · ")}</p>
      )}
      {nobody.length > 0 && <p className="text-xs mt-1 text-[#B45309]">ยังไม่ได้เลือกช่าง: {nobody.map(l => l.label).join(", ")}</p>}
      {touchesPaid.length > 0 && dirty && (
        <p className="text-xs mt-1 text-[#B45309]">{touchesPaid.map(nameOf).join(", ")} ยืนยันจ่ายวันนี้ไปแล้ว ยอดที่จ่ายจะไม่เปลี่ยนเอง ต้องเปิดแก้ในหน้าค่าตอบแทน</p>
      )}
      <p aria-live="polite" className="text-xs mt-1" style={{ color: note?.ok ? "#166534" : "#B91C1C" }}>{note?.text}</p>
      {dirty && <button type="button" onClick={save} disabled={busy} className="w-full mt-1 py-2! rounded-lg! text-sm! font-semibold text-white! bg-[#8B1D24]! disabled:opacity-50">{busy ? "กำลังบันทึก…" : "บันทึกค่าคอม"}</button>}
    </div>
  );
}

/** After a service change kept a hand-typed commission: ask before replacing it. */
export async function askCommission(bookingId: string, kept: { currentSatang: number; suggestedSatang: number; oldServiceId: string } | null | undefined): Promise<void> {
  if (!kept) return;
  const yes = window.confirm(`คิวนี้มีคนแก้ค่าคอมไว้เอง ${baht(kept.currentSatang)}\nบริการใหม่คิดได้ ${baht(kept.suggestedSatang)}\n\nเปลี่ยนเป็น ${baht(kept.suggestedSatang)} ไหม? (ยกเลิก = ใช้ยอดเดิม)`);
  if (!yes) return;
  const res = await fetch(`/api/admin/bookings/${bookingId}/commission`, {
    method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ replaceServiceId: kept.oldServiceId }),
  }).catch(() => null);
  if (!res?.ok) window.alert("เปลี่ยนค่าคอมไม่สำเร็จ กรุณาแก้ในช่องค่าคอม");
}
