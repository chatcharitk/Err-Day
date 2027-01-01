"use client";
import { Fragment, useState, useMemo } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import type { StaffPayoutRow } from "@/lib/payroll";
import { workMinutes, countedTimes, autoOtHours, OT_GRACE_MINUTES, OT_BLOCK_MINUTES } from "@/lib/finance-math";
import SettingsTab, {
  type StaffCfg,
  type ServiceCfg,
  type AddonCfg,
} from "./PayrollSettings";
import { PAY_CADENCES, paidPerDay } from "@/lib/payslip-shared";
import CommissionEditor from "@/components/CommissionEditor";
import FinanceHistory from "@/components/FinanceHistory";
import { buildAllBranchesSummary, buildDailySummary } from "@/lib/payroll-summary";
import css from "@/components/Finance.module.css";

interface Branch {
  id: string;
  name: string;
}
interface Props {
  branches: Branch[];
  activeBranchId: string;
  activeDate: string;
  todayStr: string;
  rows: StaffPayoutRow[];
  /** The day's rows for every branch, for the all-branches report. */
  branchRows: { branchId: string; name: string; rows: StaffPayoutRow[] }[];
  /** Finished work today whose commission has no stylist yet. */
  unassigned: { id: string; time: string; customer: string; amountSatang: number }[];
  staffConfig: StaffCfg[];
  services: ServiceCfg[];
  addons: AddonCfg[];
  basePath?: string;
}
const money = (s: number) =>
  `฿${(s / 100).toLocaleString("th-TH", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const localTime = (s: string | null) =>
  s
    ? new Date(new Date(s).getTime() + 7 * 3600000).toISOString().slice(11, 16)
    : "";
const hoursText = (m: number) =>
  `${Math.floor(m / 60)} ชม.${m % 60 ? ` ${m % 60} นาที` : ""}`;
/** Why the counted times differ from the actual ones, e.g. "มาก่อนกะ 20 นาที (ไม่นับ)". */
function countedNotes(c: NonNullable<StaffPayoutRow["counted"]>): string[] {
  if (c.basis !== "SHIFT") return ["ไม่มีกะ / เวลาไม่ตรงกะ — นับตามเวลาจริง"];
  const n: string[] = [];
  if (c.earlyMinutes > 0) n.push(`มาก่อนกะ ${c.earlyMinutes} นาที (ไม่นับ)`);
  if (c.lateMinutes > 0) n.push(`สาย ${c.lateMinutes} นาที`);
  if (c.overMinutes > 0)
    n.push(
      c.overCountedMinutes
        ? `ออกเกินกะ ${c.overMinutes} นาที → นับ ${c.overCountedMinutes} นาที`
        : `ออกเกินกะ ${c.overMinutes} นาที (ไม่เกิน ${OT_GRACE_MINUTES} — นับตามกะ)`,
    );
  if (c.leftEarlyMinutes > 0) n.push(`ออกก่อนกะ ${c.leftEarlyMinutes} นาที`);
  return n;
}
type DayState = "paid" | "pending" | "off";
const DAY_STATE_LABEL: Record<DayState, string> = {
  paid: "จ่ายแล้ว",
  pending: "รอตรวจ",
  off: "ไม่ได้เข้าสาขานี้",
};
/**
 * Card colour in the staff list. "off" = not paid and nothing at this branch that
 * day: no shift, clock-in, live booking or amount. Staff who work across branches
 * are listed at each one, so someone at another branch is "off" here. A planned
 * shift with no clock-in stays "pending", because it still needs checking.
 */
function dayState(r: StaffPayoutRow): DayState {
  if (r.status === "PAID") return "paid";
  const active =
    r.shifts.length > 0 ||
    !!r.clockIn ||
    !!r.holidayOt ||
    r.bookings.some((b) => b.status !== "CANCELLED" && b.status !== "NO_SHOW") ||
    [r.otHours, r.commissionSatang, r.bookingTipSatang, r.tipSatang, r.travelSatang, r.adjustmentSatang].some(
      (n) => n !== 0,
    );
  return active ? "pending" : "off";
}
export default function PayrollView(props: Props) {
  const router = useRouter();
  const {
    branches,
    activeBranchId,
    activeDate,
    todayStr,
    rows,
    branchRows,
    basePath = "/admin/payroll",
  } = props;
  const [tab, setTab] = useState("daily");
  const [staffId, setStaffId] = useState(rows[0]?.staffId ?? "");
  const [assigning, setAssigning] = useState<string | null>(null);
  const selected = rows.find((r) => r.staffId === staffId) ?? rows[0];
  const branchName = branches.find((b) => b.id === activeBranchId)?.name ?? "";
  const summaryText = useMemo(
    () => buildDailySummary(branchName, activeDate, rows),
    [branchName, activeDate, rows],
  );
  const allText = useMemo(
    () => buildAllBranchesSummary(activeDate, branchRows),
    [activeDate, branchRows],
  );
  const pendingIn = (list: StaffPayoutRow[]) => list.filter((r) => dayState(r) === "pending").map((r) => r.name);
  // Mobile already shows "ค่าตอบแทนพนักงาน" in its own sticky header (see
  // admin/m/payroll/page.tsx), so repeating it here as a big h1 + subtitle is
  // pure duplication there. Desktop has no page-level title of its own, so it
  // still needs this — just smaller than before.
  const isMobile = basePath.startsWith("/admin/m");
  const nav = (branch: string, date: string) =>
    router.push(
      `${basePath}?branchId=${encodeURIComponent(branch)}&date=${date}`,
    );
  return (
    <main className={css.page}>
      {!isMobile && (
        <>
          <h1 style={{ fontSize: 20 }}>ค่าตอบแทนพนักงาน</h1>
          <p className={css.muted} style={{ fontSize: 12 }}>
            ตรวจเวลา งานที่คิดค่ามือ และยอดจ่ายให้ครบในหน้าเดียว
          </p>
        </>
      )}
      <nav className={css.toolbar} aria-label="ค่าตอบแทน">
        {[
          ["daily", "ตรวจและจ่ายรายวัน"],
          ["report", "รายงานการทำงาน"],
          ["settings", "ตั้งค่าค่าตอบแทน"],
        ].map(([id, label]) => (
          <button key={id} aria-pressed={tab === id} onClick={() => setTab(id)}>
            {label}
          </button>
        ))}
      </nav>
      {(tab === "daily" || tab === "report") && (
        <div className={css.fields}>
          <label>
            สาขา
            <select
              value={activeBranchId}
              onChange={(e) => nav(e.target.value, activeDate)}
            >
              {branches.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            วันที่ทำงาน
            <input
              type="date"
              value={activeDate}
              max={todayStr}
              onChange={(e) => {
                if (e.target.value) nav(activeBranchId, e.target.value);
              }}
            />
          </label>
        </div>
      )}
      {tab === "daily" && (
        <DaySummary
          all={{
            text: allText,
            pending: branchRows
              .map((b) => ({ name: b.name, people: pendingIn(b.rows) }))
              .filter((b) => b.people.length > 0)
              .map((b) => `${b.name}: ${b.people.join(", ")}`),
          }}
          one={{ text: summaryText, pending: pendingIn(rows).length ? [pendingIn(rows).join(", ")] : [] }}
        />
      )}
      {tab === "daily" && props.unassigned.length > 0 && (
        <div className={css.warning}>
          <b>งานที่ค่าคอมยังไม่มีเจ้าของ</b>
          {props.unassigned.map((b) => (
            <p key={b.id}>
              {b.time} {b.customer} · {money(b.amountSatang)}{" "}
              <button type="button" aria-expanded={assigning === b.id} onClick={() => setAssigning(assigning === b.id ? null : b.id)}>
                {assigning === b.id ? "ปิด" : "เลือกช่าง"}
              </button>
            </p>
          ))}
          {assigning && <CommissionEditor key={assigning} bookingId={assigning} onSaved={() => router.refresh()} />}
        </div>
      )}
      {tab === "daily" && (
        <div className={css.layout}>
          <aside className={css.people} aria-label="เลือกพนักงาน">
            {rows.length > 0 && (
              <p className={css.peopleLegend}>
                {(["paid", "pending", "off"] as const).map((state) => (
                  <span key={state} data-state={state}>
                    {DAY_STATE_LABEL[state]}{" "}
                    {rows.filter((r) => dayState(r) === state).length}
                  </span>
                ))}
              </p>
            )}
            {rows.map((r) => {
              const state = dayState(r);
              return (
                <button
                  key={r.staffId}
                  data-state={state}
                  aria-pressed={selected?.staffId === r.staffId}
                  onClick={() => setStaffId(r.staffId)}
                >
                  <span>{r.name}</span>
                  <span>
                    {state !== "off" && `${r.completedCount} งาน · `}
                    {r.holidayOt && "OT วันหยุด · "}
                    <b>{DAY_STATE_LABEL[state]}</b>
                  </span>
                  <span>{money(r.totalSatang)}</span>
                </button>
              );
            })}
          </aside>
          {selected ? (
            <DailyReview
              key={`${activeDate}:${activeBranchId}:${selected.staffId}:${selected.sourceToken}`}
              row={selected}
              date={activeDate}
              branchId={activeBranchId}
              basePath={basePath}
            />
          ) : (
            <p>ยังไม่มีพนักงาน</p>
          )}
        </div>
      )}
      {tab === "report" && (
        <ReportControls
          basePath={basePath}
          branchId={activeBranchId}
          day={activeDate}
          staff={props.staffConfig.filter((s) => s.branchId === activeBranchId)}
        />
      )}
      {tab === "settings" && (
        <SettingsTab
          branches={branches}
          staffConfig={props.staffConfig}
          services={props.services}
          addons={props.addons}
        />
      )}
    </main>
  );
}
/** One-tap daily report: copy it, or open LINE's share sheet to send it to whoever pays the staff. */
type Summary = { text: string; pending: string[] };
function DaySummary({ all, one }: { all: Summary; one: Summary }) {
  const [scope, setScope] = useState<"all" | "one">("all");
  const { text, pending } = scope === "all" ? all : one;
  const [copied, setCopied] = useState(false);
  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      const ta = document.createElement("textarea");
      ta.value = text;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand("copy");
      ta.remove();
    }
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }
  const btn = {
    padding: "8px 14px", borderRadius: 10, fontSize: 13, fontWeight: 600, cursor: "pointer",
    border: "1px solid #E8D8CC", background: "white", color: "#3B2A24", width: "auto", textDecoration: "none",
  } as const;
  return (
    <section
      aria-label="สรุปส่งแพร"
      style={{ margin: "12px 0", padding: 12, borderRadius: 14, border: "1px solid #E8D8CC", background: "#FFFBF7" }}
    >
      <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 8, marginBottom: 8 }}>
        <strong style={{ fontSize: 14, flex: 1, minWidth: 140 }}>สรุปส่งแพร (คอม · OT · ทิป)</strong>
        <button type="button" onClick={copy} style={{ ...btn, background: copied ? "#DCFCE7" : "white" }}>
          {copied ? "คัดลอกแล้ว ✓" : "คัดลอกข้อความ"}
        </button>
        <a
          href={`https://line.me/R/share?text=${encodeURIComponent(text)}`}
          target="_blank" rel="noopener noreferrer"
          style={{ ...btn, background: "#06C755", color: "white", border: "1px solid #06C755" }}
        >
          ส่งทาง LINE
        </a>
      </div>
      <div role="group" aria-label="เลือกสาขาในข้อความ" style={{ display: "flex", gap: 8, marginBottom: 8 }}>
        {([["all", "ทุกสาขา"], ["one", "เฉพาะสาขานี้"]] as const).map(([id, label]) => (
          <button
            key={id}
            type="button"
            aria-pressed={scope === id}
            onClick={() => { setScope(id); setCopied(false); }}
            style={{ ...btn, padding: "5px 12px", fontSize: 12.5, ...(scope === id ? { background: "#3B2A24", color: "white", border: "1px solid #3B2A24" } : {}) }}
          >
            {label}
          </button>
        ))}
      </div>
      {pending.length > 0 && (
        <p className={css.warning} style={{ margin: "0 0 8px", fontSize: 12.5, whiteSpace: "pre-line" }}>
          {`ยังรอตรวจ ยอดอาจเปลี่ยน\n${pending.join("\n")}`}
        </p>
      )}
      <pre style={{ margin: 0, whiteSpace: "pre-wrap", wordBreak: "break-word", fontSize: 12.5, lineHeight: 1.6, fontFamily: "inherit", color: "#3B2A24" }}>
        {text}
      </pre>
    </section>
  );
}
function DailyReview({
  row: r,
  date,
  branchId,
  basePath,
}: {
  row: StaffPayoutRow;
  date: string;
  branchId: string;
  basePath: string;
}) {
  const router = useRouter();
  const [clockIn, setClockIn] = useState(localTime(r.clockIn));
  const [clockOut, setClockOut] = useState(localTime(r.clockOut));
  const [attNotes, setAttNotes] = useState(r.attendanceNotes);
  const [mode, setMode] = useState(r.otMode);
  const [ot, setOt] = useState(String(r.otHours));
  const [holiday, setHoliday] = useState(!!r.holidayOt);
  const [commissionMode, setCommissionMode] = useState(
    r.commissionOverridden ? "MANUAL" : "AUTO",
  );
  const [commission, setCommission] = useState(
    String(r.commissionSatang / 100),
  );
  const [tip, setTip] = useState(String(r.tipSatang / 100));
  const [travel, setTravel] = useState(String(r.travelSatang / 100));
  const [adjustment, setAdjustment] = useState(
    String(r.adjustmentSatang / 100),
  );
  const [reason, setReason] = useState(r.adjustmentReason);
  const [payment, setPayment] = useState("CASH");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [reopen, setReopen] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);
  const [reopenReason, setReopenReason] = useState("");
  const paid = r.status === "PAID";
  const start = clockIn ? `${date}T${clockIn}:00+07:00` : null;
  const end = clockOut ? `${date}T${clockOut}:00+07:00` : null;
  let minutes: number | null = null,
    timeError = "";
  try {
    // Saving with only clockIn (still on shift) is fine — minutes just stays
    // unknown until clockOut is filled in. Only flag a real error the other
    // way around (an exit time with no entry time).
    if (start && end) minutes = workMinutes(start, end, 0);
    else if (end && !start) timeError = "กรอกเวลาเข้าก่อนเวลาออก";
  } catch (e) {
    timeError = e instanceof Error ? e.message : "เวลาไม่ถูกต้อง";
  }
  // Paid rows show their snapshot; pending rows recount live as the times are typed.
  const plan = r.shiftStart && r.shiftEnd ? { start: r.shiftStart, end: r.shiftEnd } : null;
  const counted = paid
    ? (r.counted ?? null)
    : start && end && minutes != null
      ? countedTimes(date, start, end, 0, plan)
      : null;
  const effectiveHours = paid
    ? r.otHours
    : mode === "MANUAL"
      ? Number(ot)
      : counted == null
        ? 0
        : autoOtHours(counted.countedMinutes, r.normalWorkMinutes);
  // OT วันหยุด is a flat extra day's pay, kept apart from the hourly OT on screen
  // (paid rows store it inside otSatang).
  const holidayPay = paid ? (r.holidaySatang ?? 0) : holiday ? r.holidayDaySatang : 0;
  const otPay = paid ? r.otSatang - holidayPay : Math.round(effectiveHours * r.otRateSatang);
  const commissionPay = paid
    ? r.commissionSatang
    : commissionMode === "MANUAL"
      ? Math.round(Number(commission) * 100)
      : r.calculatedCommissionSatang;
  const tipPay = paid ? r.tipSatang : Math.round(Number(tip) * 100);
  const travelPay = paid ? r.travelSatang : Math.round(Number(travel) * 100);
  const adjPay = paid
    ? r.adjustmentSatang
    : Math.round(Number(adjustment) * 100);
  const total =
    commissionPay + otPay + holidayPay + r.bookingTipSatang + tipPay + travelPay + adjPay;
  const invalid =
    !Number.isFinite(total) ||
    total < 0 ||
    effectiveHours < 0 ||
    effectiveHours > 24 ||
    commissionPay < 0 ||
    tipPay < 0 ||
    travelPay < 0 ||
    !!timeError;
  async function submit(action: "save" | "settle" | "reopen") {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const res = await fetch("/api/admin/payroll", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          staffId: r.staffId,
          date,
          sourceToken: r.sourceToken,
          action,
          clockIn: start,
          clockOut: end,
          breakMinutes: 0,
          attendanceNotes: attNotes,
          otMode: mode,
          otHours: Number(ot),
          holidayOt: holiday,
          commissionSatang:
            commissionMode === "MANUAL"
              ? Math.round(Number(commission) * 100)
              : null,
          tipSatang: Math.round(Number(tip) * 100),
          travelSatang: Math.round(Number(travel) * 100),
          adjustmentSatang: Math.round(Number(adjustment) * 100),
          adjustmentReason: reason,
          paymentMethod: payment,
          reason: reopenReason,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "บันทึกไม่สำเร็จ");
        return;
      }
      router.refresh();
    } catch {
      setError("เชื่อมต่อไม่สำเร็จ ข้อมูลที่กรอกยังอยู่ กรุณาลองใหม่");
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className={css.panel}>
      <h2>
        {r.name}{" "}
        <span className={css.badge}>
          {paid ? "ยืนยันจ่ายแล้ว" : "ตรวจยอดก่อนจ่าย"}
        </span>
      </h2>
      <p className={css.muted}>
        ฐาน{r.payType === "PART_TIME" ? "พาร์ทไทม์/วัน" : paidPerDay(r.payType) ? "ค่าแรง/วัน" : "เงินเดือน"}{" "}
        {money(r.baseSatang)} · จ่ายฐานเงินแยกตามรอบ{" "}
        {PAY_CADENCES[r.payCadence].replace("ราย", "")}
        {r.payCadence === "DAILY" && r.holidayDaySatang > 0 && ` (วันละ ${money(r.holidayDaySatang)})`}
      </p>
      {paid && (
        <p className={css.muted}>
          {r.paidAt
            ? `ยืนยันจ่าย ${new Date(r.paidAt).toLocaleString("th-TH", { timeZone: "Asia/Bangkok" })}`
            : "ไม่ระบุวันที่จ่ายจริงในข้อมูลเดิม"}
        </p>
      )}
      {r.legacySnapshot && (
        <p className={css.warning}>
          รายการเก่าเก็บเฉพาะยอดจ่าย
          รายละเอียดบุ๊กกิ้งด้านล่างเป็นข้อมูลปัจจุบัน อาจต่างจากวันที่จ่าย
        </p>
      )}
      {r.changedSincePaid && (
        <p className={css.warning}>
          บุ๊กกิ้งเปลี่ยนหลังจ่ายแล้ว ยอดด้านล่างยังเป็นยอดที่ยืนยันจ่าย
          หากต้องแก้ให้เปิดแก้พร้อมเหตุผล
        </p>
      )}
      <h3>เวลาเข้า–ออกจริง</h3>
      <p className={css.muted}>
        กะตามแผน: {r.shifts.join(", ") || "ยังไม่จัดกะ"} · เกณฑ์ปกติ{" "}
        {r.normalWorkMinutes / 60} ชม./วัน
      </p>
      <p className={css.muted}>
        นับเวลาตามกะ: มาก่อนกะนับตั้งแต่เวลากะ · ออกเกินกะไม่เกิน {OT_GRACE_MINUTES} นาทีนับตามกะ ·
        เกินกว่านั้นนับเพิ่มทีละ {OT_BLOCK_MINUTES} นาที (ผ่อน {OT_GRACE_MINUTES} นาทีทุกช่วง)
      </p>
      <fieldset
        disabled={paid || busy}
        style={{ border: 0, padding: 0, margin: 0 }}
      >
        <div className={css.fields}>
          <label>
            เข้างานจริง
            <input
              type="time"
              value={clockIn}
              onChange={(e) => setClockIn(e.target.value)}
            />
          </label>
          <label>
            ออกงานจริง
            <input
              type="time"
              value={clockOut}
              onChange={(e) => setClockOut(e.target.value)}
            />
          </label>
        </div>
        <label>
          หมายเหตุ / เหตุผลแก้เวลา
          <input
            value={attNotes}
            onChange={(e) => setAttNotes(e.target.value)}
            placeholder="เช่น แก้เวลาออกตามบันทึกหน้าร้าน"
          />
        </label>
      </fieldset>
      <p aria-live="polite">
        ทำงานจริง {minutes == null ? "—" : hoursText(minutes)}
        {counted && (
          <>
            {" "}· นับ {localTime(counted.countedIn)}–{localTime(counted.countedOut)} ={" "}
            {hoursText(counted.countedMinutes)}
          </>
        )}{" "}
        · OT {mode === "MANUAL" && !paid ? "กำหนดเอง" : `${effectiveHours} ชม.`}
        {(paid ? !!r.holidayOt : holiday) && " + OT วันหยุด (+1 แรง)"}
      </p>
      {counted && countedNotes(counted).length > 0 && (
        <p className={css.muted}>{countedNotes(counted).join(" · ")}</p>
      )}
      {timeError && <p className={css.error}>{timeError}</p>}
      <h3>รายละเอียดงานและค่ามือ</h3>
      <div className={css.tableWrap}>
        <table className={css.table}>
          <thead>
            <tr>
              <th>เวลา / งาน</th>
              <th>สถานะ / ที่มาค่ามือ</th>
              <th>ค่ามือ / ทิป</th>
            </tr>
          </thead>
          <tbody>
            {r.bookings.map((b) => (
              <Fragment key={b.id}>
              <tr>
                <td>
                  {b.time}
                  <br />
                  {/* The booking name is the link — no separate "open" label. */}
                  <Link
                    href={`/admin/calendar?date=${date}&branchId=${encodeURIComponent(branchId)}&bookingId=${encodeURIComponent(b.id)}`}
                  >
                    {b.customer} · {b.service}
                  </Link>
                  {b.addons && <p className={css.muted}>+ {b.addons}</p>}
                </td>
                <td>
                  {b.status === "COMPLETED"
                    ? "เสร็จแล้ว"
                    : b.status === "CANCELLED"
                      ? "ยกเลิก"
                      : "ยังไม่เสร็จ"}
                  <p className={css.muted}>
                    {b.primary || b.commissionSatang > 0 ? b.source : "ผู้ช่วย — ไม่คิดค่ามือ"}
                  </p>
                </td>
                <td>
                  {money(b.commissionSatang)}
                  {b.tipSatang > 0 && (
                    <p className={css.muted}>ทิป {money(b.tipSatang)}</p>
                  )}
                  {!b.id.includes(":") && b.status === "COMPLETED" && (
                    <p><button type="button" aria-expanded={editing === b.id} onClick={() => setEditing(editing === b.id ? null : b.id)}>{editing === b.id ? "ปิด" : "แก้ / แบ่ง"}</button></p>
                  )}
                </td>
              </tr>
              {editing === b.id && (
                <tr><td colSpan={3}><CommissionEditor bookingId={b.id} onSaved={() => router.refresh()} /></td></tr>
              )}
              </Fragment>
            ))}
            {!r.bookings.length && (
              <tr>
                <td colSpan={3}>ไม่มีงานในวันนี้</td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      <h3>ตรวจยอดจ่าย</h3>
      <fieldset
        disabled={paid || busy}
        style={{ border: 0, padding: 0, margin: 0 }}
      >
        <div className={css.toolbar} style={{ alignItems: "center", marginBottom: 12 }}>
          <button
            type="button"
            aria-pressed={paid ? !!r.holidayOt : holiday}
            onClick={() => setHoliday(!holiday)}
          >
            {(paid ? r.holidayOt : holiday) ? "✓ OT วันหยุด" : "+ บันทึก OT วันหยุด"}
          </button>
          <span className={css.muted}>
            มาทำงานในวันหยุดของตัวเอง → เพิ่ม 1 แรง (
            {paidPerDay(r.payType) ? "ค่าแรง 1 วัน" : "เงินเดือน ÷ 30"} ={" "}
            {money(r.holidayDaySatang)}) และยังได้ OT ชั่วโมงที่เกินตามปกติ
          </span>
        </div>
        <div className={css.fields}>
          <label>
            วิธีคิดค่าคอม
            <select
              value={commissionMode}
              onChange={(e) => setCommissionMode(e.target.value)}
            >
              <option value="AUTO">รวมจากบุ๊กกิ้ง</option>
              <option value="MANUAL">กำหนดยอดรวมเอง</option>
            </select>
          </label>
          {commissionMode === "MANUAL" && (
            <label>
              ค่าคอมรวม (฿)
              <input
                type="number"
                min="0"
                step="0.01"
                value={commission}
                onChange={(e) => setCommission(e.target.value)}
              />
            </label>
          )}
          <label>
            วิธีคิด OT
            <select value={mode} onChange={(e) => setMode(e.target.value)}>
              <option value="AUTO">คำนวณจากเวลาจริง</option>
              <option value="MANUAL">กำหนด OT เอง</option>
            </select>
          </label>
          {mode === "MANUAL" && (
            <label>
              OT (ชั่วโมง)
              <input
                type="number"
                min="0"
                max="24"
                step="0.01"
                value={ot}
                onChange={(e) => setOt(e.target.value)}
              />
            </label>
          )}
          <label>
            ทิปเพิ่มเติม (฿)
            <input
              type="number"
              min="0"
              step="0.01"
              value={tip}
              onChange={(e) => setTip(e.target.value)}
            />
          </label>
          <label>
            ค่าเดินทาง (฿)
            <input
              type="number"
              min="0"
              step="0.01"
              value={travel}
              onChange={(e) => setTravel(e.target.value)}
            />
          </label>
          <label>
            ปรับเพิ่ม / ลด (฿)
            <input
              type="number"
              step="0.01"
              value={adjustment}
              onChange={(e) => setAdjustment(e.target.value)}
            />
          </label>
        </div>
        <label style={{ marginTop: 12 }}>
          เหตุผลแก้ค่าคอม / กำหนด OT เอง / ปรับยอด
          <input
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="ระบุเหตุผลเพื่อเก็บประวัติ"
          />
        </label>
      </fieldset>
      <div className={css.tableWrap}>
        <table className={css.table}>
          <tbody>
            <tr>
              <td>
                ค่ามือ {r.completedCount} งาน
                {commissionMode === "MANUAL" && !paid && (
                  <span className={css.muted}> · กำหนดเอง</span>
                )}
              </td>
              <td>{money(commissionPay)}</td>
            </tr>
            <tr>
              <td>
                OT{" "}
                {Number.isFinite(effectiveHours)
                  ? effectiveHours.toFixed(2)
                  : "—"}{" "}
                ชม. × {money(r.otRateSatang)}/ชม.
              </td>
              <td>{money(otPay)}</td>
            </tr>
            {holidayPay > 0 || (!paid && holiday) ? (
              <tr>
                <td>OT วันหยุด (+1 แรง)</td>
                <td>{money(holidayPay)}</td>
              </tr>
            ) : null}
            {r.bookingTipSatang > 0 && (
              <tr>
                <td>ทิปจากบุ๊กกิ้ง</td>
                <td>{money(r.bookingTipSatang)}</td>
              </tr>
            )}
            <tr>
              <td>ทิปเพิ่มเติม</td>
              <td>{money(tipPay)}</td>
            </tr>
            <tr>
              <td>ค่าเดินทาง</td>
              <td>{money(travelPay)}</td>
            </tr>
            <tr>
              <td>ปรับเพิ่ม / ลด</td>
              <td>{money(adjPay)}</td>
            </tr>
          </tbody>
        </table>
      </div>
      {r.warnings.map((w) => (
        <p key={w} className={css.warning}>
          {w}
        </p>
      ))}
      {error && (
        <p className={css.error} role="alert">
          {error}{" "}
          <button onClick={() => router.refresh()}>โหลดข้อมูลล่าสุด</button>
        </p>
      )}
      <div className={css.total} aria-live="polite">
        <div>
          {paid ? "จ่ายแล้ว" : "ยอดจ่ายสุทธิ"}
          <strong style={{ display: "block" }}>
            {Number.isFinite(total) ? money(total) : "—"}
          </strong>
        </div>
        {(!paid || !r.expenseId) && (
          <label>
            วิธีจ่าย
            <select
              value={payment}
              onChange={(e) => setPayment(e.target.value)}
            >
              <option value="CASH">เงินสด</option>
              <option value="TRANSFER">โอนเงิน</option>
              <option value="OTHER">อื่น ๆ</option>
            </select>
          </label>
        )}
      </div>
      <div className={css.toolbar}>
        {!paid && (
          <button disabled={busy || invalid} onClick={() => submit("save")}>
            บันทึกการตรวจไว้ก่อน
          </button>
        )}
        {(!paid || !r.expenseId) && (
          <button
            className={css.primary}
            disabled={
              busy || invalid || (!paid && mode === "AUTO" && minutes == null)
            }
            onClick={() => submit("settle")}
          >
            {busy
              ? "กำลังบันทึก…"
              : paid
                ? "ลงรายจ่ายจากยอดเดิม"
                : "ยืนยันจ่ายและบันทึกรายจ่าย"}
          </button>
        )}
        {r.expenseId && (
          <Link
            className={css.link}
            href={`${basePath.startsWith("/admin/m") ? "/admin/m/expenses" : "/admin/expenses"}/${r.expenseId}`}
          >
            รายจ่าย / แนบหลักฐาน
          </Link>
        )}
        {paid && (
          <button onClick={() => setReopen(!reopen)}>
            เปิดแก้ OT / ค่าคอมที่จ่ายแล้ว
          </button>
        )}
      </div>
      <FinanceHistory
        query={new URLSearchParams({
          entity: "PAYROLL",
          staffId: r.staffId,
          date,
        }).toString()}
      />
      {reopen && (
        <div>
          <p className={css.warning}>
            เปิดแก้จะยกเลิกรายจ่ายเดิมและเก็บประวัติ
            เมื่อยืนยันใหม่จะสร้างรายการฉบับแก้ไข
          </p>
          <label>
            เหตุผลเปิดแก้
            <input
              value={reopenReason}
              onChange={(e) => setReopenReason(e.target.value)}
            />
          </label>
          <button
            disabled={busy || !reopenReason.trim()}
            onClick={() => submit("reopen")}
          >
            เปิดแก้รายการนี้
          </button>
        </div>
      )}
    </section>
  );
}
function ReportControls({
  basePath,
  branchId,
  day,
  staff,
}: {
  basePath: string;
  branchId: string;
  day: string;
  staff: StaffCfg[];
}) {
  const [from, setFrom] = useState(day.slice(0, 7) + "-01"),
    [to, setTo] = useState(day),
    [staffId, setStaffId] = useState("");
  const query = new URLSearchParams({
    branchId,
    from,
    to,
    ...(staffId ? { staffId } : {}),
  }).toString();
  return (
    <section className={css.panel} style={{ marginTop: 20 }}>
      <h2>สรุปการทำงานและค่าตอบแทน</h2>
      <div className={css.fields}>
        <label>
          ตั้งแต่
          <input
            type="date"
            value={from}
            max={to}
            onChange={(e) => setFrom(e.target.value)}
          />
        </label>
        <label>
          ถึง
          <input
            type="date"
            value={to}
            min={from}
            onChange={(e) => setTo(e.target.value)}
          />
        </label>
        <label>
          พนักงาน
          <select value={staffId} onChange={(e) => setStaffId(e.target.value)}>
            <option value="">ทุกคนในสาขา</option>
            {staff.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        </label>
      </div>
      <p className={css.muted}>
        รายงานแยกเวลาทำงาน ค่ามือ OT ทิป ยอดปรับ และสถานะจ่าย
        รายเดือนรวมจากรายการเดิมโดยไม่ลงรายจ่ายซ้ำ
        ฐานเงินแสดงแยกจากเงินที่จ่ายรายวัน
      </p>
      <div className={css.toolbar}>
        <Link className={css.link} href={`${basePath}/report?${query}`}>
          ดูรายงาน / พิมพ์ / คัดลอกสรุปส่งพนักงาน
        </Link>
        <Link className={css.link} href={`${basePath}/attendance?${query}`}>
          เวลาเข้า–ออกเทียบกะ
        </Link>
        <a
          className={css.link}
          href={`/api/admin/payroll/report?${query}&format=csv`}
        >
          ดาวน์โหลดสรุปรายวัน CSV
        </a>
        <a
          className={css.link}
          href={`/api/admin/payroll/report?${query}&format=bookings`}
        >
          ดาวน์โหลดรายละเอียดงาน CSV
        </a>
      </div>
    </section>
  );
}
