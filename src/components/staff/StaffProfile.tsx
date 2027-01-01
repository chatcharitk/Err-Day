"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, Check, ChevronLeft, ChevronRight, KeyRound, Pencil, Phone, Trash2 } from "lucide-react";
import type { ProfileLog, StaffProfileData } from "@/lib/staff-profile";
import { PAY_CADENCES, PAY_TYPES, paidPerDay } from "@/lib/payslip-shared";
import { ssoCeiling } from "@/lib/sso";
import { daysWithoutShift, WEEKDAYS, weeklyOffText } from "@/lib/staff-status";
import BalanceCard from "./BalanceCard";
import { ClockForm } from "./ClockEditor";
import ShiftCalendar from "./ShiftCalendar";
import { Avatar, BORDER, MUTED, PRIMARY, SOFT, StatusPill, TEXT, WARN, baht, dateTh, hm, hrs, inputCls, payLabel, send } from "./ui";

const monthTh = (m: string) => dateTh(m + "-01", { month: "long", year: "numeric" });
const shiftMonth = (m: string, n: number) => {
  const [y, mo] = m.split("-").map(Number);
  return new Date(Date.UTC(y, mo - 1 + n, 1)).toISOString().slice(0, 7);
};

type Tab = "time" | "pay" | "info";

/** Everything about one employee: clock times, shifts, pay and personal details. */
export default function StaffProfile({ data: d, basePath }: { data: StaffProfileData; basePath: string }) {
  const [tab, setTab] = useState<Tab>("time");
  const thisMonth = d.today.slice(0, 7);
  const href = (m: string) => `${basePath}/${d.id}?month=${m}`;
  // Narrow screens show one tab at a time; wide ones show everything.
  const on = (t: Tab) => (tab === t ? "" : "hidden @4xl:block");
  const t0 = d.todaySlots;

  return (
    <div className="@container" style={{ color: TEXT }}>
      <Link href={basePath} className="inline-flex items-center gap-1 text-sm mb-3 py-1" style={{ color: MUTED }}>
        <ArrowLeft className="w-4 h-4" /> พนักงานทั้งหมด
      </Link>

      <header className="rounded-2xl bg-white p-4 @4xl:p-5 mb-4" style={{ border: `1px solid ${BORDER}` }}>
        <div className="flex items-center gap-4">
          <Avatar name={d.name} url={d.avatarUrl} size={60} status={d.status} />
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <h1 className="text-xl font-semibold">{d.name}</h1>
              {d.isActive ? <StatusPill status={d.status} /> : <span className="text-sm" style={{ color: WARN }}>ออกแล้ว</span>}
            </div>
            <p className="text-sm" style={{ color: MUTED }}>{d.rows.map(r => r.branch).join(" · ") || "ไม่มีสาขา"}{d.weeklyOff.length > 0 && ` · หยุด${weeklyOffText(d.weeklyOff)}`}</p>
          </div>
          {d.phone && (
            <a href={`tel:${d.phone.replace(/[^\d+]/g, "")}`} aria-label={`โทรหา ${d.name}`}
              className="flex items-center gap-2 h-10 px-3 rounded-xl text-sm whitespace-nowrap" style={{ border: `1px solid ${BORDER}` }}>
              <Phone className="w-4 h-4" /><span className="hidden @2xl:inline">{d.phone}</span>
            </a>
          )}
        </div>
        {t0.length > 0 && (
          <div className="mt-3 pt-3 border-t space-y-1 text-sm tabular-nums" style={{ borderColor: "#F3E8DF" }}>
            {t0.map((s, i) => (
              <p key={i}>
                <b className="font-medium">วันนี้ {s.shift ?? "ไม่มีกะ"}</b> <span style={{ color: MUTED }}>{s.branch} · เข้า {hm(s.clockIn)} · ออก {hm(s.clockOut)}</span>
              </p>
            ))}
          </div>
        )}
      </header>

      <div className="flex gap-1 p-1 mb-4 rounded-xl @4xl:hidden" style={{ background: "#F3E8DF" }}>
        {([["time", "เวลาและกะ"], ["pay", "เงินเดือน"], ["info", "ข้อมูล"]] as const).map(([k, label]) => (
          <button key={k} onClick={() => setTab(k)} aria-pressed={tab === k} className="flex-1 h-9 rounded-lg text-sm font-medium"
            style={tab === k ? { background: "white", color: PRIMARY } : { color: MUTED }}>{label}</button>
        ))}
      </div>

      <div className={`flex items-center gap-1 mb-3 ${tab === "info" ? "hidden @4xl:flex" : ""}`}>
        <Link href={href(shiftMonth(d.month, -1))} scroll={false} aria-label="เดือนก่อน" className="p-2 rounded-lg hover:bg-white"><ChevronLeft className="w-4 h-4" /></Link>
        <h2 className="font-semibold text-base min-w-32 text-center">{monthTh(d.month)}</h2>
        {d.month <= thisMonth
          ? <Link href={href(shiftMonth(d.month, 1))} scroll={false} aria-label="เดือนถัดไป" className="p-2 rounded-lg hover:bg-white"><ChevronRight className="w-4 h-4" /></Link>
          : <span className="p-2 opacity-30"><ChevronRight className="w-4 h-4" /></span>}
        {d.month !== thisMonth && <Link href={href(thisMonth)} scroll={false} className="ml-1 text-sm underline" style={{ color: PRIMARY }}>เดือนนี้</Link>}
      </div>

      <div className="grid gap-4 @4xl:grid-cols-[minmax(0,1fr)_340px] items-start">
        <div className={`space-y-4 min-w-0 ${on("time")}`}>
          <Stats d={d} />
          {/* key: a new month or a refreshed plan starts with nothing selected */}
          <ShiftCalendar key={d.month} d={d} />
          <TimeLog key={d.month} d={d} future={d.month > thisMonth} />
        </div>
        <div className="space-y-4 min-w-0">
          {d.pay && <div className={`space-y-4 ${on("pay")}`}><BalanceCard key={d.month} d={d} pay={d.pay} expensesPath={basePath.replace(/staff$/, "expenses")} /><PayCard d={d} pay={d.pay} /><Earnings d={d} pay={d.pay} /></div>}
          {!d.pay && tab === "pay" && <p className="text-sm @4xl:hidden" style={{ color: MUTED }}>เฉพาะเจ้าของดูข้อมูลเงินเดือนได้</p>}
          <div className={`space-y-4 ${on("info")}`}><InfoCard d={d} /><BranchCard d={d} basePath={basePath} /></div>
        </div>
      </div>
    </div>
  );
}

function Card({ title, action, children }: { title: string; action?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section className="rounded-2xl bg-white p-4" style={{ border: `1px solid ${BORDER}` }}>
      <div className="flex items-center justify-between mb-2 min-h-8">
        <h3 className="font-semibold">{title}</h3>{action}
      </div>
      {children}
    </section>
  );
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-4 py-1.5 text-sm">
      <span style={{ color: MUTED }}>{label}</span><span className="text-right tabular-nums">{children}</span>
    </div>
  );
}

const EditBtn = ({ onClick, children }: { onClick: () => void; children: React.ReactNode }) => (
  <button onClick={onClick} className="inline-flex items-center gap-1 px-2.5 h-8 rounded-lg text-sm" style={{ color: PRIMARY }}>
    <Pencil className="w-3.5 h-3.5" /> {children}
  </button>
);

function SaveBar({ busy, err, onCancel }: { busy: boolean; err: string; onCancel: () => void }) {
  return (
    <>
      {err && <p role="alert" className="text-sm" style={{ color: WARN }}>{err}</p>}
      <div className="flex gap-2 pt-1">
        <button disabled={busy} className="px-5 h-10 rounded-xl text-sm font-medium text-white disabled:opacity-50" style={{ background: PRIMARY }}>{busy ? "กำลังบันทึก…" : "บันทึก"}</button>
        <button type="button" onClick={onCancel} className="px-4 h-10 rounded-xl text-sm" style={{ color: MUTED }}>ยกเลิก</button>
      </div>
    </>
  );
}

/** Save, then close the form and reload the page data. */
function useSave(onDone: () => void) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const save = async (url: string, method: string, body?: unknown) => {
    setBusy(true); setErr("");
    const e = await send(url, method, body);
    setBusy(false);
    if (e) { setErr(e); return false; }
    onDone();
    router.refresh();
    return true;
  };
  return { busy, err, setErr, save };
}

function Stats({ d }: { d: StaffProfileData }) {
  const s = d.stats;
  const first = d.shifts[0]?.date;
  const off = first ? daysWithoutShift(d.shifts.map(x => x.date), first).length : 0;
  const tiles: { label: string; value: string; sub?: string; warn?: boolean }[] = [
    { label: "มาทำงาน", value: `${s.days} วัน`, sub: `ตารางหยุด ${off} วัน` },
    { label: "OT", value: `${hrs(s.otHours)} ชม.` },
    { label: "มาสาย", value: s.lateDays ? `${s.lateDays} วัน` : "ไม่มี", sub: s.lateMinutes ? `รวม ${s.lateMinutes} นาที` : undefined, warn: s.lateDays > 0 },
    { label: "เวลาไม่ครบ", value: s.missing ? `${s.missing} ครั้ง` : "ไม่มี", sub: s.missing ? "ขาดสแกนเข้า/ออก" : undefined, warn: s.missing > 0 },
    { label: "งานที่ทำเสร็จ", value: `${d.jobs} งาน` },
  ];
  return (
    <div className="grid grid-cols-2 @2xl:grid-cols-5 gap-2">
      {tiles.map(t => (
        <div key={t.label} className="rounded-xl bg-white px-3 py-3 last:col-span-2 @2xl:last:col-span-1" style={{ border: `1px solid ${BORDER}` }}>
          <p className="text-xs" style={{ color: MUTED }}>{t.label}</p>
          <p className="text-lg font-semibold tabular-nums" style={t.warn ? { color: WARN } : undefined}>{t.value}</p>
          {t.sub && <p className="text-xs" style={{ color: MUTED }}>{t.sub}</p>}
        </div>
      ))}
    </div>
  );
}

function logNotes(r: ProfileLog): { text: string; warn: boolean }[] {
  const c = r.counted, out: { text: string; warn: boolean }[] = [];
  if (r.flag) out.push({ text: r.flag, warn: r.flag !== "กำลังทำงาน" });
  if (r.countedAt) out.push({ text: `นับเวลารวมที่${r.countedAt}`, warn: false });
  if (c?.lateMinutes) out.push({ text: `สาย ${c.lateMinutes} นาที`, warn: true });
  if (c?.leftEarlyMinutes) out.push({ text: `ออกก่อน ${c.leftEarlyMinutes} นาที`, warn: true });
  if (c?.overCountedMinutes) out.push({ text: `เกินกะ นับ ${c.overCountedMinutes} นาที`, warn: false });
  if (r.holidayOt) out.push({ text: "OT วันหยุด", warn: false });
  return out;
}

function TimeLog({ d, future }: { d: StaffProfileData; future: boolean }) {
  const logs = d.logs;
  const [all, setAll] = useState(false);
  /** "staffId|date" of the row being edited, or "new". */
  const [edit, setEdit] = useState("");
  const close = () => setEdit("");
  const rows = all ? logs : logs.slice(0, 10);
  return (
    <Card title="เวลาเข้า–ออกงาน" action={!future && d.rows.length > 0 && edit !== "new" && <EditBtn onClick={() => setEdit("new")}>เพิ่มเวลา</EditBtn>}>
      {edit === "new" && <NewClock d={d} onClose={close} />}
      {logs.length === 0 ? (
        <p className="py-6 text-center text-sm" style={{ color: MUTED }}>{future ? "ยังไม่ถึงเดือนนี้" : "ไม่มีข้อมูลเวลาในเดือนนี้"}</p>
      ) : (
        <>
          <div className="hidden @2xl:grid grid-cols-[110px_120px_120px_minmax(0,1fr)_90px] gap-3 pb-1.5 text-xs" style={{ color: MUTED }}>
            <span>วันที่</span><span>กะ</span><span>เข้า–ออกจริง</span><span>หมายเหตุ</span><span className="text-right">OT</span>
          </div>
          <ul>
            {rows.map(r => (
              <li key={`${r.staffId}|${r.date}`} className="grid grid-cols-[1fr_auto] @2xl:grid-cols-[110px_120px_120px_minmax(0,1fr)_90px] gap-x-3 gap-y-0.5 py-2.5 border-t text-sm tabular-nums" style={{ borderColor: "#F3E8DF" }}>
                <span className="font-medium">{dateTh(r.date)}<span className="block text-xs font-normal" style={{ color: MUTED }}>{r.branch}</span></span>
                <span className="text-right @2xl:text-left"><span className="text-xs @2xl:hidden" style={{ color: MUTED }}>กะ </span>{r.shift ?? "ไม่มีกะ"}</span>
                <span className="font-medium"><span className="text-xs font-normal @2xl:hidden" style={{ color: MUTED }}>จริง </span>{r.clockIn ? `${hm(r.clockIn)}–${r.clockOut ? hm(r.clockOut) : "?"}` : "—"}</span>
                <span className="order-last @2xl:order-none col-span-2 @2xl:col-span-1">
                  {logNotes(r).map((n, i) => <span key={i} style={{ color: n.warn ? WARN : MUTED }}>{i > 0 && " · "}{n.text}</span>)}
                </span>
                <span className="text-right">
                  {r.otHours ? <>{<span className="@2xl:hidden">OT </span>}{hrs(r.otHours)} ชม.</> : "—"}
                  {r.clockIn && !r.countedAt && <span className="block text-xs" style={{ color: MUTED }}>{r.status === "PAID" ? "จ่ายแล้ว" : "รอจ่าย"}</span>}
                  {r.status !== "PAID" && !r.countedAt && edit !== `${r.staffId}|${r.date}` && (
                    <button onClick={() => setEdit(`${r.staffId}|${r.date}`)} className="block ml-auto h-9 text-xs font-medium underline" style={{ color: PRIMARY }}>
                      {r.clockIn ? "แก้เวลา" : "ใส่เวลา"}
                    </button>
                  )}
                </span>
                {edit === `${r.staffId}|${r.date}` && <div className="order-last col-span-full pt-2"><ClockForm target={r} today={d.today} onClose={close} /></div>}
              </li>
            ))}
          </ul>
          {logs.length > 10 && (
            <button onClick={() => setAll(v => !v)} className="w-full h-10 mt-1 text-sm font-medium" style={{ color: PRIMARY }}>
              {all ? "ย่อรายการ" : `ดูทั้งหมด ${logs.length} รายการ`}
            </button>
          )}
        </>
      )}
    </Card>
  );
}

type Pay = NonNullable<StaffProfileData["pay"]>;

/** Times for a day that is not in the list, e.g. came in without a planned shift. */
function NewClock({ d, onClose }: { d: StaffProfileData; onClose: () => void }) {
  const [date, setDate] = useState(d.month === d.today.slice(0, 7) ? d.today : d.month + "-01");
  const [staffId, setStaffId] = useState(d.rows[0].id);
  const st = { borderColor: BORDER, color: TEXT };
  const row = d.logs.find(r => r.staffId === staffId && r.date === date);
  return (
    <div className="space-y-2.5 pb-3">
      <div className="grid grid-cols-2 gap-3">
        <label className="block text-xs" style={{ color: MUTED }}>วันที่
          <input type="date" value={date} max={d.today} onChange={e => setDate(e.target.value)} className={`${inputCls} mt-1`} style={st} />
        </label>
        <label className="block text-xs" style={{ color: MUTED }}>สาขา
          <select value={staffId} onChange={e => setStaffId(e.target.value)} className={`${inputCls} mt-1`} style={st}>
            {d.rows.map(r => <option key={r.id} value={r.id}>{r.branch}</option>)}
          </select>
        </label>
      </div>
      <ClockForm key={`${staffId}|${date}`} target={{ staffId, date, clockIn: row?.clockIn ?? null, clockOut: row?.clockOut ?? null }} today={d.today} onClose={onClose} />
    </div>
  );
}

function PayCard({ d, pay }: { d: StaffProfileData; pay: Pay }) {
  const [edit, setEdit] = useState(false);
  return (
    <Card title="ฐานเงินเดือน" action={!edit && <EditBtn onClick={() => setEdit(true)}>แก้ไข</EditBtn>}>
      {edit ? <PayForm d={d} pay={pay} onClose={() => setEdit(false)} /> : (
        <>
          <p className="text-2xl font-semibold tabular-nums mb-1" style={pay.baseSatang > 0 ? undefined : { color: WARN }}>{payLabel(pay)}</p>
          <Row label="ประเภท">{PAY_TYPES[pay.payType]} · จ่าย{PAY_CADENCES[pay.payCadence]}</Row>
          <Row label="OT ต่อชั่วโมง">{baht(pay.otPerHourSatang)}{pay.otRateSatang != null && <span style={{ color: MUTED }}> (กำหนดเอง)</span>}</Row>
          <Row label="มาทำงานวันหยุด">+{baht(pay.holidaySatang)}</Row>
          <Row label="ชั่วโมงปกติต่อวัน">{hrs(pay.normalWorkMinutes / 60)} ชม.</Row>
          <Row label="ประกันสังคม">{pay.sso ? `หัก ${pay.sso.employee === undefined ? "5%" : baht(pay.sso.employee)}${pay.sso.support ? ` · ร้านช่วย ${baht(pay.sso.support)}` : ""}` : "ไม่หัก"}</Row>
          {pay.history.length > 0 && (
            <div className="mt-2 pt-2 border-t" style={{ borderColor: "#F3E8DF" }}>
              <p className="text-xs mb-1" style={{ color: MUTED }}>ประวัติปรับฐาน</p>
              {pay.history.map(h => (
                <p key={h.at} className="flex justify-between text-sm tabular-nums">
                  <span style={{ color: MUTED }}>{dateTh(new Date(Date.parse(h.at) + 7 * 3600000).toISOString().slice(0, 10), { day: "numeric", month: "short", year: "2-digit" })}</span>
                  <span>{h.from > 0 ? `${baht(h.from)} → ` : "ตั้งเป็น "}{baht(h.to)}</span>
                </p>
              ))}
            </div>
          )}
        </>
      )}
    </Card>
  );
}

function PayForm({ d, pay, onClose }: { d: StaffProfileData; pay: Pay; onClose: () => void }) {
  const [payType, setPayType] = useState(pay.payType);
  const [cadence, setCadence] = useState(pay.payCadence);
  const [base, setBase] = useState(String(pay.baseSatang / 100));
  const [hours, setHours] = useState(String(pay.normalWorkMinutes / 60));
  const [ot, setOt] = useState(pay.otRateSatang == null ? "" : String(pay.otRateSatang / 100));
  const [sso, setSso] = useState(!!pay.sso);
  const [ssoPay, setSsoPay] = useState(pay.sso?.employee === undefined ? "" : String(pay.sso.employee / 100));
  const [ssoShop, setSsoShop] = useState(pay.sso?.support ? String(pay.sso.support / 100) : "");
  const { busy, err, setErr, save } = useSave(onClose);

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const b = Number(base), h = Number(hours), o = ot.trim() === "" ? null : Number(ot);
    if (base.trim() === "" || !(b >= 0)) { setErr("ใส่ฐานเงินเป็นตัวเลข"); return; }
    if (!(h > 0 && h <= 24)) { setErr("ชั่วโมงปกติต้องอยู่ระหว่าง 0–24"); return; }
    if (o !== null && !(o >= 0)) { setErr("ใส่เรต OT เป็นตัวเลข หรือเว้นว่าง"); return; }
    const shares = [ssoPay, ssoShop].map(v => (v.trim() === "" ? null : Number(v)));
    if (sso && shares.some(v => v !== null && !(v >= 0))) { setErr("ใส่ยอดประกันสังคมเป็นตัวเลข หรือเว้นว่าง"); return; }
    const [employee, support] = shares.map(v => (v === null ? null : Math.round(v * 100)));
    save(`/api/admin/staff/${d.id}`, "PATCH", {
      payType, payCadence: cadence, baseSatang: Math.round(b * 100), normalWorkMinutes: Math.round(h * 60),
      otRateSatang: o === null ? null : Math.round(o * 100),
      sso: sso ? { employee, support } : null,
    });
  };
  const L = "block text-xs", st = { borderColor: BORDER, color: TEXT };
  return (
    <form onSubmit={submit} className="space-y-3">
      <div className="grid grid-cols-2 gap-3">
        <label className={L} style={{ color: MUTED }}>ประเภท
          <select value={payType} onChange={e => setPayType(e.target.value as Pay["payType"])} className={`${inputCls} mt-1`} style={st}>
            {Object.entries(PAY_TYPES).map(([v, label]) => <option key={v} value={v}>{label}</option>)}
          </select>
        </label>
        <label className={L} style={{ color: MUTED }}>รอบจ่าย
          <select value={cadence} onChange={e => setCadence(e.target.value as Pay["payCadence"])} className={`${inputCls} mt-1`} style={st}>
            {Object.entries(PAY_CADENCES).map(([v, label]) => <option key={v} value={v}>{label}</option>)}
          </select>
        </label>
        <label className={L} style={{ color: MUTED }}>ฐาน (บาท{paidPerDay(payType) ? "/วัน" : "/เดือน"})
          <input inputMode="decimal" value={base} onChange={e => setBase(e.target.value)} className={`${inputCls} mt-1`} style={st} />
        </label>
        <label className={L} style={{ color: MUTED }}>ชั่วโมงปกติ/วัน
          <input inputMode="decimal" value={hours} onChange={e => setHours(e.target.value)} className={`${inputCls} mt-1`} style={st} />
        </label>
      </div>
      <label className={L} style={{ color: MUTED }}>OT บาท/ชม. (เว้นว่าง = คิดจากฐานให้)
        <input inputMode="decimal" value={ot} onChange={e => setOt(e.target.value)} className={`${inputCls} mt-1`} style={st} />
      </label>
      <label className="flex items-start gap-2.5 text-sm py-1">
        <input type="checkbox" checked={sso} onChange={e => setSso(e.target.checked)} className="mt-0.5 w-5 h-5 shrink-0" style={{ accentColor: PRIMARY }} />
        <span>หักประกันสังคมในสลิป
          <span className="block text-xs" style={{ color: MUTED }}>เปิดเฉพาะคนที่ขึ้นทะเบียนกับร้านแล้ว มีผลกับสลิปที่สร้างหรือดึงข้อมูลใหม่หลังจากนี้</span>
        </span>
      </label>
      {sso && (
        <div>
          <div className="grid grid-cols-2 gap-3">
            <label className={L} style={{ color: MUTED }}>หักพนักงาน (บาท/เดือน)
              <input inputMode="decimal" placeholder="คิด 5% ให้" value={ssoPay} onChange={e => setSsoPay(e.target.value)} className={`${inputCls} mt-1`} style={st} />
            </label>
            <label className={L} style={{ color: MUTED }}>ร้านช่วยเพิ่มให้ (บาท/เดือน)
              <input inputMode="decimal" placeholder="ไม่มี" value={ssoShop} onChange={e => setSsoShop(e.target.value)} className={`${inputCls} mt-1`} style={st} />
            </label>
          </div>
          <p className="text-xs mt-1" style={{ color: MUTED }}>หักพนักงาน: เว้นว่าง = คิด 5% ของฐานเงิน + ค่าคอม สูงสุด ฿{(ssoCeiling(d.month) * 0.05 / 100).toLocaleString("th-TH")} · ร้านช่วย: บวกเป็นรายได้ในสลิป แยกจากส่วนนายจ้างที่ร้านนำส่ง สปส.</p>
        </div>
      )}
      <p className="text-xs" style={{ color: MUTED }}>ใช้กับทุกสาขาของคนนี้ วันที่จ่ายไปแล้วไม่เปลี่ยน วันที่ยังรอจ่ายจะคิดด้วยค่าใหม่</p>
      <SaveBar busy={busy} err={err} onCancel={onClose} />
    </form>
  );
}

function Earnings({ d, pay }: { d: StaffProfileData; pay: Pay }) {
  const total = pay.lines.reduce((s, l) => s + (l.kind === "DEDUCTION" ? -l.amountSatang : l.amountSatang), 0);
  return (
    <Card title={`รายได้ ${dateTh(d.month + "-01", { month: "long" })}`}>
      {pay.lines.length === 0 ? <p className="text-sm py-2" style={{ color: MUTED }}>ยังไม่มีรายการ</p> : (
        <>
          {pay.lines.map((l, i) => <Row key={i} label={l.label}>{l.kind === "DEDUCTION" ? "−" : ""}{baht(l.amountSatang)}</Row>)}
          <div className="flex justify-between pt-2 mt-1 border-t font-semibold tabular-nums" style={{ borderColor: BORDER }}>
            <span>รวม</span><span>{baht(total)}</span>
          </div>
          <p className="text-xs mt-1.5" style={{ color: MUTED }}>
            {paidPerDay(pay.payType) ? "ค่าแรงนับถึงวันนี้" : "ฐานคิดเต็มเดือน"} ส่วนที่เหลือนับเฉพาะวันที่กดจ่ายแล้ว{pay.lines.some(l => l.kind === "DEDUCTION") ? "" : " ยังไม่หักอะไร"}
            {pay.pendingDays > 0 && <span style={{ color: WARN }}> · ยังไม่รวม {pay.pendingDays} วันที่รอจ่าย</span>}
          </p>
        </>
      )}
      {pay.slips.length > 0 && (
        <div className="mt-3 pt-2 border-t" style={{ borderColor: "#F3E8DF" }}>
          <p className="text-xs mb-1" style={{ color: MUTED }}>สลิปเงินเดือน</p>
          {pay.slips.map(s => (
            <Link key={s.month} href={`/admin/payslips?month=${s.month}`} prefetch={false} className="flex items-center justify-between py-1.5 text-sm tabular-nums">
              <span>{dateTh(s.month + "-01", { month: "short", year: "2-digit" })} <span className="text-xs" style={{ color: MUTED }}>{s.status === "ISSUED" ? "ออกแล้ว" : "ร่าง"}</span></span>
              <span className="inline-flex items-center gap-1">{baht(s.netSatang)} <ChevronRight className="w-3.5 h-3.5" style={{ color: MUTED }} /></span>
            </Link>
          ))}
        </div>
      )}
    </Card>
  );
}

function InfoCard({ d }: { d: StaffProfileData }) {
  const [mode, setMode] = useState<"view" | "edit" | "pin">("view");
  const close = () => setMode("view");
  const { busy, err, setErr, save } = useSave(close);
  const [name, setName] = useState(d.name);
  const [phone, setPhone] = useState(d.phone ?? "");
  const [off, setOff] = useState(d.weeklyOff);
  const [pin, setPin] = useState("");
  const st = { borderColor: BORDER, color: TEXT };
  const open = (m: "edit" | "pin") => { setName(d.name); setPhone(d.phone ?? ""); setOff(d.weeklyOff); setPin(""); setErr(""); setMode(m); };

  return (
    <Card title="ข้อมูลพนักงาน" action={mode === "view" && <EditBtn onClick={() => open("edit")}>แก้ไข</EditBtn>}>
      {mode === "edit" && (
        <form className="space-y-3" onSubmit={e => { e.preventDefault(); if (!name.trim()) { setErr("ใส่ชื่อก่อน"); return; } save(`/api/admin/staff/${d.id}`, "PATCH", { name: name.trim(), phone: phone.trim(), weeklyOff: off }); }}>
          <label className="block text-xs" style={{ color: MUTED }}>ชื่อ
            <input value={name} onChange={e => setName(e.target.value)} className={`${inputCls} mt-1`} style={st} />
          </label>
          <label className="block text-xs" style={{ color: MUTED }}>เบอร์โทร
            <input type="tel" value={phone} onChange={e => setPhone(e.target.value)} className={`${inputCls} mt-1`} style={st} />
          </label>
          <p className="text-xs" style={{ color: MUTED }}>เบอร์ใช้เชื่อมคนเดียวกันข้ามสาขา ถ้าใส่เบอร์ที่ตรงกับคนอื่นในระบบ จะรวมเป็นคนเดียวกัน</p>
          <div role="group" aria-label="วันหยุดประจำ">
            <p className="text-xs mb-1.5" style={{ color: MUTED }}>วันหยุดประจำ (เลือกได้มากกว่า 1 วัน)</p>
            <div className="flex flex-wrap gap-2">
              {WEEKDAYS.map(([n, label]) => {
                const on = off.includes(n);
                return (
                  <button key={n} type="button" aria-pressed={on} onClick={() => setOff(on ? off.filter(x => x !== n) : [...off, n])}
                    className="h-10 px-3 rounded-lg text-sm" style={on ? { background: PRIMARY, color: "white", border: `1px solid ${PRIMARY}` } : { background: "white", border: `1px solid ${BORDER}` }}>{label}</button>
                );
              })}
            </div>
          </div>
          <SaveBar busy={busy} err={err} onCancel={close} />
        </form>
      )}
      {mode === "pin" && (
        <form className="space-y-3" onSubmit={e => { e.preventDefault(); if (!/^\d{4}$/.test(pin)) { setErr("PIN ต้องเป็นตัวเลข 4 หลัก"); return; } save(`/api/admin/staff/${d.id}/passcode`, "PUT", { pin }); }}>
          <label className="block text-xs" style={{ color: MUTED }}>PIN ใหม่ 4 หลัก (ใช้ได้ทุกสาขา)
            <input autoFocus inputMode="numeric" maxLength={4} value={pin} onChange={e => setPin(e.target.value.replace(/\D/g, ""))}
              className={`${inputCls} mt-1 tracking-[0.4em] font-semibold`} style={st} />
          </label>
          <SaveBar busy={busy} err={err} onCancel={close} />
        </form>
      )}
      {mode === "view" && (
        <>
          {d.legalName && <Row label="ชื่อจริง">{d.legalName}</Row>}
          <Row label="เบอร์โทร">{d.phone ?? <span style={{ color: WARN }}>ยังไม่มี</span>}</Row>
          <Row label="กะแรกในระบบ">{d.firstShift ? dateTh(d.firstShift, { day: "numeric", month: "short", year: "numeric" }) : "—"}</Row>
          <Row label="วันหยุดประจำ">{weeklyOffText(d.weeklyOff) ?? <span style={{ color: MUTED }}>ยังไม่ได้ใส่</span>}</Row>
          <Row label="หยุดครั้งถัดไป">{d.nextOff ? dateTh(d.nextOff) : "—"}</Row>
          <Row label="เข้าแอปพนักงานล่าสุด">{d.lastLoginAt ? `${dateTh(new Date(Date.parse(d.lastLoginAt) + 7 * 3600000).toISOString().slice(0, 10), { day: "numeric", month: "short" })} ${hm(d.lastLoginAt)}` : "ยังไม่เคย"}</Row>
          <Row label="PIN เข้าแอป">{d.hasPin ? <b className="font-semibold tracking-widest">{d.pin ?? "••••"}</b> : <span style={{ color: WARN }}>ยังไม่ได้ตั้ง</span>}</Row>
          {err && <p role="alert" className="text-sm" style={{ color: WARN }}>{err}</p>}
          <div className="flex gap-2 mt-2">
            <button onClick={() => open("pin")} className="flex-1 h-9 rounded-lg text-sm inline-flex items-center justify-center gap-1.5" style={{ border: `1px solid ${BORDER}` }}>
              <KeyRound className="w-3.5 h-3.5" /> {d.hasPin ? "เปลี่ยน PIN" : "ตั้ง PIN"}
            </button>
            {d.hasPin && (
              <button disabled={busy} className="px-3 h-9 rounded-lg text-sm disabled:opacity-50" style={{ border: `1px solid ${BORDER}`, color: WARN }}
                onClick={() => { if (confirm(`ลบ PIN ของ ${d.name}? จะเข้าแอปพนักงานไม่ได้จนกว่าจะตั้งใหม่`)) save(`/api/admin/staff/${d.id}/passcode`, "DELETE"); }}>ลบ PIN</button>
            )}
          </div>
        </>
      )}
    </Card>
  );
}

function BranchCard({ d, basePath }: { d: StaffProfileData; basePath: string }) {
  const router = useRouter();
  const { busy, err, setErr, save } = useSave(() => {});
  const [removing, setRemoving] = useState(false);
  const mine = new Set(d.rows.map(r => r.branchId));

  const remove = async () => {
    if (!confirm(`เอา ${d.name} ออกจากรายชื่อพนักงานทุกสาขา? ประวัติเวลาและเงินเดือนยังอยู่`)) return;
    setRemoving(true);
    for (const r of d.rows) {
      const e = await send(`/api/admin/staff/${r.id}`, "DELETE");
      if (e) { setErr(e); setRemoving(false); router.refresh(); return; }
    }
    router.push(basePath);
    router.refresh();
  };

  return (
    <Card title="สาขาที่ทำงาน">
      <div className="space-y-1.5">
        {d.branches.map(b => {
          const on = mine.has(b.id), locked = !on && !d.linkable;
          return (
            <button key={b.id} disabled={busy || removing || locked} aria-pressed={on}
              onClick={() => { if (!on || confirm(`เอา ${d.name} ออกจากสาขา${b.name}? กะและประวัติเดิมยังอยู่`)) save(`/api/admin/staff/${d.id}/branches`, "POST", { branchId: b.id, active: !on }); }}
              className="w-full flex items-center justify-between h-10 px-3 rounded-xl text-sm disabled:opacity-50"
              style={on ? { background: SOFT, border: `1px solid ${PRIMARY}` } : { border: `1px dashed ${BORDER}`, color: MUTED }}>
              {b.name}{on ? <Check className="w-4 h-4" style={{ color: PRIMARY }} /> : <span>+ เพิ่ม</span>}
            </button>
          );
        })}
      </div>
      {!d.linkable && <p className="text-xs mt-2" style={{ color: MUTED }}>ใส่เบอร์โทรก่อน จึงเพิ่มสาขาอื่นได้</p>}
      {err && <p role="alert" className="text-sm mt-2" style={{ color: WARN }}>{err}</p>}
      {d.isActive && (
        <button onClick={remove} disabled={removing || busy} className="mt-4 inline-flex items-center gap-1.5 text-sm disabled:opacity-50" style={{ color: WARN }}>
          <Trash2 className="w-3.5 h-3.5" /> {removing ? "กำลังเอาออก…" : "พนักงานลาออก / เอาออกจากระบบ"}
        </button>
      )}
    </Card>
  );
}

