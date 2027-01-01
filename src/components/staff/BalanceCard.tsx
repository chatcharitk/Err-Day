"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ChevronRight, Plus } from "lucide-react";
import { isAdvance, paidPerDay } from "@/lib/payslip-shared";
import type { StaffProfileData } from "@/lib/staff-profile";
import { BORDER, MUTED, PRIMARY, TEXT, WARN, baht, dateTh, inputCls, send } from "./ui";

type Pay = NonNullable<StaffProfileData["pay"]>;
const METHOD: Record<string, string> = { CASH: "เงินสด", TRANSFER: "โอน", CARD: "บัตร", OTHER: "อื่นๆ" };
const minus = (satang: number) => (satang > 0 ? "−" : "") + baht(satang);
const dayTh = (ymd: string) => dateTh(ymd, { day: "numeric", month: "short" });

/** Money paid so far this month, what is left, and a form to record an advance. */
export default function BalanceCard({ d, pay, expensesPath }: { d: StaffProfileData; pay: Pay; expensesPath: string }) {
  const [adding, setAdding] = useState(false);
  const b = pay.balance;
  if (!b) return null;
  const month = dateTh(d.month + "-01", { month: "long" });
  // Paid every day: offer today's wage until it has been recorded.
  const daily = pay.payCadence === "DAILY" && d.month === d.today.slice(0, 7);
  const paidToday = daily && pay.payments.some(p => (p.paidDate ?? p.date) === d.today && !isAdvance(p.notes));
  const wage = daily && !paidToday ? Math.max(0, Math.min(pay.holidaySatang, b.remainingSatang)) : 0;
  const over = b.remainingSatang < 0;
  const unset = pay.baseSatang <= 0 && !pay.fromSlip;
  const line = "flex items-baseline justify-between gap-4 py-1.5 text-sm";

  return (
    <section className="rounded-2xl bg-white p-4" style={{ border: `1px solid ${BORDER}` }}>
      <h3 className="font-semibold mb-2">จ่ายแล้ว / คงเหลือ {month}</h3>
      <div className="grid grid-cols-2 gap-4 tabular-nums">
        <div>
          <p className="text-xs" style={{ color: MUTED }}>จ่ายไปแล้ว</p>
          <p className="text-xl font-semibold">{baht(b.paidSatang)}</p>
        </div>
        <div>
          <p className="text-xs" style={{ color: MUTED }}>{over && !unset ? "จ่ายเกินยอดในระบบ" : "คงเหลือ"}</p>
          <p className="text-xl font-semibold" style={{ color: unset || over ? WARN : PRIMARY }}>{unset ? "ยังไม่ได้ตั้งฐาน" : baht(Math.abs(b.remainingSatang))}</p>
        </div>
      </div>

      <div className="mt-2 pt-2 border-t tabular-nums" style={{ borderColor: "#F3E8DF" }}>
        <p className={line}><span style={{ color: MUTED }}>รายได้{pay.fromSlip ? "ตามสลิป" : month}{pay.lines.some(l => l.ssoWageSatang !== undefined) && !pay.fromSlip ? " หลังหักประกันสังคม" : ""}</span><span>{baht(b.totalSatang)}</span></p>
        <p className={line}><span style={{ color: MUTED }}>จ่ายรายวันแล้ว (คอม OT ทิป)</span><span>{minus(b.paidDailySatang)}</span></p>
        <p className={line}><span style={{ color: MUTED }}>เบิกล่วงหน้า / เงินเดือนที่จ่ายแล้ว</span><span>{minus(b.paidSalarySatang)}</span></p>
        {pay.payments.map(p => (
          <Link key={p.id} href={`${expensesPath}/${p.id}`} prefetch={false} className="flex items-center justify-between gap-3 py-2 pl-3 text-sm">
            <span>{dayTh(p.paidDate ?? p.date)}
              <span className="text-xs" style={{ color: p.confirmed ? MUTED : WARN }}> {!p.confirmed ? "ร่าง ยังไม่นับ" : isAdvance(p.notes) ? "เบิกล่วงหน้า" : "เงินเดือน / ค่าแรง"}{p.paymentMethod && ` · ${METHOD[p.paymentMethod] ?? p.paymentMethod}`}</span>
            </span>
            <span className="inline-flex items-center gap-1">{baht(p.amountSatang)} <ChevronRight className="w-3.5 h-3.5" style={{ color: MUTED }} /></span>
          </Link>
        ))}
      </div>
      <p className="text-xs mt-1" style={{ color: MUTED }}>
        {paidPerDay(pay.payType) && !pay.fromSlip ? "ค่าแรงนับวันที่มีกะถึงวันนี้" : "คิดจากฐานเต็มเดือน"}
        {pay.pendingDays > 0 && ` · ยังไม่รวมคอม/OT ของ ${pay.pendingDays} วันที่รอจ่าย`}
      </p>

      {paidToday && <p className="text-sm mt-2" style={{ color: PRIMARY }}>✓ จ่ายค่าแรงวันนี้แล้ว</p>}
      {adding ? <PaymentForm d={d} remaining={unset ? null : b.remainingSatang} wage={wage} onClose={() => setAdding(false)} /> : (
        <button onClick={() => setAdding(true)} className="mt-3 w-full h-10 rounded-xl text-sm font-medium text-white inline-flex items-center justify-center gap-1.5" style={{ background: PRIMARY }}>
          <Plus className="w-4 h-4" /> {wage > 0 ? `จ่ายค่าแรงวันนี้ ${baht(wage)}` : "บันทึกเบิก / จ่ายเงิน"}
        </button>
      )}
    </section>
  );
}

function PaymentForm({ d, remaining, wage, onClose }: { d: StaffProfileData; remaining: number | null; /** Today's wage to fill in; 0 = none. */ wage: number; onClose: () => void }) {
  const router = useRouter();
  // One id per form: a double tap or a retry can't record the money twice.
  const [requestId] = useState(() => crypto.randomUUID());
  const [kind, setKind] = useState<"ADVANCE" | "SALARY">(!wage && d.month === d.today.slice(0, 7) ? "ADVANCE" : "SALARY");
  const [method, setMethod] = useState<"TRANSFER" | "CASH">(wage ? "CASH" : "TRANSFER");
  const [amount, setAmount] = useState(wage ? String(wage / 100) : "");
  const [paidDate, setPaidDate] = useState(d.today);
  const [note, setNote] = useState(wage ? `ค่าแรง ${dayTh(d.today)}` : "");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const value = Number(amount.replace(/,/g, ""));
  const satang = value > 0 ? Math.round(value * 100) : 0;
  const after = remaining === null ? null : remaining - satang;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!satang) { setErr("ใส่จำนวนเงินก่อน"); return; }
    setBusy(true); setErr("");
    const error = await send(`/api/admin/staff/${d.id}/payments`, "POST", {
      requestId, month: d.month, kind, paymentMethod: method, amountSatang: satang, paidDate, note: note.trim(),
    });
    setBusy(false);
    if (error) { setErr(error); return; }
    onClose();
    router.refresh();
  };

  const L = "block text-xs", st = { borderColor: BORDER, color: TEXT };
  return (
    <form onSubmit={submit} className="mt-3 pt-3 border-t space-y-3" style={{ borderColor: BORDER }}>
      <Choice value={kind} onChange={setKind} options={[["ADVANCE", "เบิกล่วงหน้า"], ["SALARY", "จ่ายเงินเดือน / ค่าแรง"]]} />
      <div className="grid grid-cols-2 gap-3">
        <label className={L} style={{ color: MUTED }}>จำนวนเงิน (บาท)
          <input autoFocus inputMode="decimal" value={amount} onChange={e => setAmount(e.target.value)} className={`${inputCls} mt-1`} style={st} />
        </label>
        <label className={L} style={{ color: MUTED }}>วันที่จ่าย
          <input type="date" value={paidDate} min={d.month + "-01"} max={d.today} onChange={e => setPaidDate(e.target.value)} className={`${inputCls} mt-1`} style={st} />
        </label>
      </div>
      <Choice value={method} onChange={setMethod} options={[["TRANSFER", "โอน"], ["CASH", "เงินสด"]]} />
      <label className={L} style={{ color: MUTED }}>หมายเหตุ (ไม่บังคับ)
        <input value={note} maxLength={200} onChange={e => setNote(e.target.value)} className={`${inputCls} mt-1`} style={st} />
      </label>
      {satang > 0 && after !== null && (
        <p className="text-sm tabular-nums" style={{ color: after < 0 ? WARN : TEXT }}>
          {after < 0 ? `เกินยอดคงเหลือ ${baht(-after)}` : `หลังจ่ายจะเหลือ ${baht(after)}`}
        </p>
      )}
      <p className="text-xs" style={{ color: MUTED }}>ลงเป็นรายจ่ายหมวดเงินเดือนให้ด้วย ไม่ต้องบันทึกซ้ำ</p>
      {err && <p role="alert" className="text-sm" style={{ color: WARN }}>{err}</p>}
      <div className="flex gap-2">
        <button disabled={busy} className="px-5 h-10 rounded-xl text-sm font-medium text-white disabled:opacity-50" style={{ background: PRIMARY }}>{busy ? "กำลังบันทึก…" : "บันทึก"}</button>
        <button type="button" onClick={onClose} className="px-4 h-10 rounded-xl text-sm" style={{ color: MUTED }}>ยกเลิก</button>
      </div>
    </form>
  );
}

function Choice<T extends string>({ value, onChange, options }: { value: T; onChange: (v: T) => void; options: [T, string][] }) {
  return (
    <div className="grid grid-cols-2 gap-2">
      {options.map(([v, label]) => (
        <button key={v} type="button" aria-pressed={value === v} onClick={() => onChange(v)} className="h-10 rounded-lg text-sm"
          style={value === v ? { border: `1.5px solid ${PRIMARY}`, color: PRIMARY, fontWeight: 600 } : { border: `1px solid ${BORDER}`, color: MUTED }}>{label}</button>
      ))}
    </div>
  );
}
