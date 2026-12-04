/**
 * "ตารางเวลาเข้า–ออกเทียบกะ" — per staff per day: the planned shift, the actual
 * clock-in/out (QR scan or admin entry), the times payroll counts against the
 * shift, and the OT hours. Read-only view over StaffShift + StaffAttendance +
 * ClockPunch + StaffDailyPayout; paid days show the figures frozen at payment.
 */
import { prisma } from "./prisma";
import { reportRange } from "./payroll-report";
import { bangkokTodayStr, type PayrollCalculation } from "./payroll";
import { autoOtHours, countedTimes, shiftWindowOf, type CountedTimes } from "./finance-math";

export interface AttendanceLogRow {
  date: string;
  staffId: string;
  name: string;
  /** "10:00–21:00" (earliest start → latest end), null = no shift planned. */
  shift: string | null;
  /** Actual times (ISO). clockOut null + clockIn set = scanned in, never out. */
  clockIn: string | null;
  clockOut: string | null;
  /** "QR" or the admin who entered / confirmed the times. */
  source: string | null;
  counted: CountedTimes | null;
  otHours: number | null;
  otManual: boolean;
  /** OT วันหยุด (+1 แรง) recorded for the day. */
  holidayOt: boolean;
  status: "PAID" | "PENDING";
  /** Problem with the day's record, if any. */
  flag: "" | "ไม่ได้ลงเวลา" | "ลืมสแกนออก" | "กำลังทำงาน" | "ไม่มีกะ";
}

export interface AttendanceLogPerson {
  staffId: string;
  name: string;
  days: number;
  lateDays: number;
  lateMinutes: number;
  missing: number;
  otHours: number;
}

const ymdOf = (d: Date) => d.toISOString().slice(0, 10);

export async function attendanceLog(sp: URLSearchParams) {
  const range = reportRange(sp);
  const { branchId, staffId, start, end } = range;
  const date = { gte: start, lte: end };
  const today = bangkokTodayStr();

  const [branch, staff] = await Promise.all([
    prisma.branch.findUniqueOrThrow({ where: { id: branchId }, select: { name: true } }),
    prisma.staff.findMany({
      where: {
        ...(staffId ? { id: staffId } : {}),
        OR: [{ branchId }, { dailyPayouts: { some: { branchId, date } } }],
      },
      select: { id: true, name: true, normalWorkMinutes: true },
      orderBy: { name: "asc" },
    }),
  ]);
  const ids = staff.map((s) => s.id);
  const [shifts, attendance, punches, payouts] = await Promise.all([
    prisma.staffShift.findMany({ where: { staffId: { in: ids }, date }, orderBy: { startTime: "asc" } }),
    prisma.staffAttendance.findMany({ where: { staffId: { in: ids }, date } }),
    prisma.clockPunch.findMany({ where: { staffId: { in: ids }, branchId, kind: "IN", date }, orderBy: { at: "asc" } }),
    prisma.staffDailyPayout.findMany({ where: { staffId: { in: ids }, branchId, date } }),
  ]);

  const key = (id: string, d: string) => `${id}|${d}`;
  const keys = new Set<string>();
  for (const x of [...shifts, ...attendance, ...punches]) keys.add(key(x.staffId, ymdOf(x.date)));
  for (const p of payouts) if (p.status === "PAID") keys.add(key(p.staffId, ymdOf(p.date)));

  const byId = new Map(staff.map((s) => [s.id, s]));
  const rows: AttendanceLogRow[] = [];
  for (const k of keys) {
    const [sid, d] = k.split("|");
    if (d > today) continue; // future shifts — nothing to compare yet
    const s = byId.get(sid)!;
    const dayShifts = shifts.filter((x) => x.staffId === sid && ymdOf(x.date) === d);
    const att = attendance.find((x) => x.staffId === sid && ymdOf(x.date) === d);
    const openIn = att ? undefined : punches.find((x) => x.staffId === sid && ymdOf(x.date) === d);
    const payout = payouts.find((x) => x.staffId === sid && ymdOf(x.date) === d);
    const paid = payout?.status === "PAID";
    const snap = paid ? (payout.calculation as unknown as PayrollCalculation | null) : null;
    const plan = shiftWindowOf(dayShifts);

    const clockIn = snap?.clockIn ?? att?.clockIn.toISOString() ?? openIn?.at.toISOString() ?? null;
    const clockOut = snap?.clockOut ?? att?.clockOut.toISOString() ?? null;
    let counted: CountedTimes | null = null;
    if (snap?.counted) counted = snap.counted;
    else if (clockIn && clockOut) {
      const brk = snap?.breakMinutes ?? att?.breakMinutes ?? 0;
      const vsShift = countedTimes(d, clockIn, clockOut, brk, plan);
      // Paid before the shift rule existed → those days were counted on the actual
      // times; still record how they compared with the shift.
      counted = paid
        ? {
            ...countedTimes(d, clockIn, clockOut, brk, null),
            earlyMinutes: vsShift.earlyMinutes,
            lateMinutes: vsShift.lateMinutes,
            overMinutes: vsShift.overMinutes,
            overCountedMinutes: vsShift.overMinutes,
            leftEarlyMinutes: vsShift.leftEarlyMinutes,
          }
        : vsShift;
    }
    const otManual = payout?.otMode === "MANUAL";
    const otHours = paid
      ? payout.otHours
      : otManual
        ? payout!.otHours
        : counted
          ? autoOtHours(counted.countedMinutes, s.normalWorkMinutes)
          : null;
    const shiftText = paid && snap?.shiftStart && snap.shiftEnd
      ? `${snap.shiftStart}–${snap.shiftEnd}`
      : plan ? `${plan.start}–${plan.end}` : null;
    const flag: AttendanceLogRow["flag"] =
      clockIn && !clockOut ? (d === today ? "กำลังทำงาน" : "ลืมสแกนออก")
      : !clockIn && shiftText ? (d === today ? "" : "ไม่ได้ลงเวลา")
      : clockIn && !shiftText ? "ไม่มีกะ"
      : "";
    if (!clockIn && !shiftText) continue; // e.g. a paid row with nothing to show
    rows.push({
      date: d, staffId: sid, name: s.name, shift: shiftText,
      clockIn, clockOut,
      source: att ? (att.confirmedBy === "QR" ? "QR" : att.confirmedBy) : openIn ? "QR" : null,
      counted, otHours, otManual,
      holidayOt: paid ? !!snap?.holidayOt : !!payout?.holidayOt,
      status: paid ? "PAID" : "PENDING",
      flag,
    });
  }
  rows.sort((a, b) => a.date.localeCompare(b.date) || (a.shift ?? "99").localeCompare(b.shift ?? "99") || a.name.localeCompare(b.name, "th"));

  const people: AttendanceLogPerson[] = staff
    .map((s) => {
      const mine = rows.filter((r) => r.staffId === s.id);
      const late = mine.filter((r) => (r.counted?.lateMinutes ?? 0) > 0);
      return {
        staffId: s.id,
        name: s.name,
        days: mine.filter((r) => r.clockIn).length,
        lateDays: late.length,
        lateMinutes: late.reduce((v, r) => v + (r.counted?.lateMinutes ?? 0), 0),
        missing: mine.filter((r) => r.flag === "ไม่ได้ลงเวลา" || r.flag === "ลืมสแกนออก").length,
        otHours: mine.reduce((v, r) => v + (r.otHours ?? 0), 0),
      };
    })
    .filter((p) => p.days > 0 || p.missing > 0);

  return { range, branch: branch.name, rows, people };
}
