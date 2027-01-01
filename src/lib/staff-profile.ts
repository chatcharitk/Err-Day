/**
 * Data behind the staff-management pages (/admin/staff and /admin/m/staff):
 * one entry per PERSON, joining their branch rows. Read-only — clock times, OT
 * and lateness come from attendanceLog (the same rule payroll uses) and the
 * month's earnings from buildPayslipDraft (the same figures as the pay slip).
 */
import { prisma } from "./prisma";
import { BRANCH_ORDER } from "@/lib/branch-order";
import { attendanceLog, type AttendanceLogRow } from "./attendance-log";
import { bangkokMonthRange, bangkokTodayStr, holidayPaySatang, otRatePerHourSatang } from "./payroll";
import { buildPayslipDrafts, payBalance, slipIsFinal, type PayBalance, type PayCadenceKey, type PayslipLine, type PayTypeKey, type SalaryPayment } from "./payslip";
import { mainRowOf, personKeyOf, personRowIds } from "./staff-person";
import type { SsoSetting } from "./sso";
import { ssoOf, ssoSettings } from "./sso-enrolled";
import { decryptPin } from "./staff-auth";
import { daysWithoutShift, nextDay, todayStatus, type TodayStatus } from "./staff-status";

const ymdOf = (d: Date) => d.toISOString().slice(0, 10);
const nowHm = () => new Date(Date.now() + 7 * 3600000).toISOString().slice(11, 16);
const shortBranch = (name: string) => name.replace(/^err\.day\s*(สาขา)?/i, "").trim() || name;
/** First day after today with no shift, as far as the plan goes. */
const nextOff = (shiftDays: string[], today: string) => daysWithoutShift(shiftDays, nextDay(today))[0] ?? null;

export interface BranchLite { id: string; name: string }

export interface TodaySlot {
  branch: string;
  shift: string | null;
  clockIn: string | null;
  clockOut: string | null;
}

export interface StaffOverviewRow {
  key: string;
  /** Row the profile link and edits go through. */
  id: string;
  name: string;
  phone: string | null;
  avatarUrl: string | null;
  hasPin: boolean;
  branchIds: string[];
  status: TodayStatus;
  today: TodaySlot[];
  nextOff: string | null;
  weeklyOff: number[];
  month: { days: number; lateDays: number; missing: number; otHours: number };
  /** Null for an admin who may not see pay. */
  pay: { payType: PayTypeKey; baseSatang: number; balance: PayBalance | null } | null;
}

const logFor = (branchId: string, from: string, to: string, staffId = "") =>
  attendanceLog(new URLSearchParams({ branchId, from, to, staffId }));

const todayOf = (rows: (AttendanceLogRow & { branch: string })[], today: string): TodaySlot[] =>
  rows.filter(r => r.date === today)
    .map(r => ({ branch: r.branch, shift: r.shift, clockIn: r.clockIn, clockOut: r.clockOut }));

export async function staffOverview(canSeePay: boolean): Promise<{ branches: BranchLite[]; people: StaffOverviewRow[] }> {
  const today = bangkokTodayStr();
  const monthStart = today.slice(0, 7) + "-01";
  const [branchRows, staff, futureShifts] = await Promise.all([
    prisma.branch.findMany({ where: { isActive: true }, orderBy: BRANCH_ORDER, select: { id: true, name: true } }),
    prisma.staff.findMany({
      where: { isActive: true },
      orderBy: { name: "asc" },
      select: {
        id: true, name: true, phone: true, avatarUrl: true, branchId: true, passcodeHash: true, weeklyOff: true,
        payType: true, baseSatang: true,
      },
    }),
    prisma.staffShift.findMany({
      where: { date: { gte: new Date(nextDay(today) + "T00:00:00Z") } },
      select: { staffId: true, date: true },
    }),
  ]);
  const branches = branchRows.map(b => ({ id: b.id, name: shortBranch(b.name) }));
  const logs = await Promise.all(branches.map(async b =>
    (await logFor(b.id, monthStart, today)).rows.map(r => ({ ...r, branch: b.name }))));
  const allRows = logs.flat();

  const groups = new Map<string, typeof staff>();
  for (const s of staff) groups.set(personKeyOf(s), [...(groups.get(personKeyOf(s)) ?? []), s]);

  const balances = canSeePay ? await balancesFor([...groups.keys()], today) : null;

  const now = nowHm();
  const people = [...groups.entries()].map(([key, rows]): StaffOverviewRow => {
    const ids = new Set(rows.map(r => r.id));
    const main = [...rows].sort((a, b) =>
      Number(b.baseSatang > 0) - Number(a.baseSatang > 0) || Number(!!b.passcodeHash) - Number(!!a.passcodeHash))[0];
    const mine = settleMoves(allRows.filter(r => ids.has(r.staffId)));
    const slots = todayOf(mine, today);
    return {
      key, id: main.id, name: main.name, phone: main.phone, avatarUrl: main.avatarUrl,
      hasPin: rows.some(r => r.passcodeHash),
      branchIds: branches.filter(b => rows.some(r => r.branchId === b.id)).map(b => b.id),
      status: todayStatus(slots, now),
      today: slots,
      nextOff: nextOff(futureShifts.filter(x => ids.has(x.staffId)).map(x => ymdOf(x.date)), today),
      weeklyOff: main.weeklyOff,
      month: monthStats(mine),
      pay: canSeePay ? { payType: main.payType, baseSatang: main.baseSatang, balance: (main.baseSatang > 0 && balances?.get(key)) || null } : null,
    };
  });
  people.sort((a, b) => a.name.localeCompare(b.name, "th"));
  return { branches, people };
}

/** This month's paid / left per person, over all their branch rows (retired ones too, like the profile). */
async function balancesFor(keys: string[], today: string): Promise<Map<string, PayBalance>> {
  const month = today.slice(0, 7);
  const all = await prisma.staff.findMany({ select: { id: true, phone: true } });
  const people = keys.map(key => ({ key, ids: all.filter(r => personKeyOf(r) === key).map(r => r.id) }));
  const [drafts, slips] = await Promise.all([
    buildPayslipDrafts(people.map(p => p.ids), month, today),
    prisma.payslip.findMany({
      where: { month, status: "ISSUED", OR: [{ personKey: { in: keys } }, { staffIds: { hasSome: people.flatMap(p => p.ids) } }] },
      select: { personKey: true, staffIds: true, lines: true, paidDailySatang: true },
    }),
  ]);
  // A slip keeps the phone key it was made with, so fall back to the branch rows on it.
  const slipOf = (p: { key: string; ids: string[] }) =>
    slips.find(s => s.personKey === p.key) ?? slips.find(s => s.staffIds.some(id => p.ids.includes(id)));
  return new Map(people.map((p, i) => [p.key, payBalance(drafts[i], slipFigures(slipOf(p)))]));
}

const slipFigures = (s: { lines: unknown; paidDailySatang: number } | null | undefined) =>
  s ? { lines: s.lines as PayslipLine[], paidDailySatang: s.paidDailySatang } : null;

/**
 * Someone who moves branch mid-day often has their whole day entered on one
 * branch row, leaving the other shift with no scan. When those times overlap
 * the other shift it is not a missing record — say where it was counted.
 */
function settleMoves<T extends AttendanceLogRow & { branch: string }>(rows: T[]): (T & { countedAt?: string })[] {
  const at = (ymd: string, hm: string) => Date.parse(`${ymd}T${hm}:00+07:00`);
  return rows.map(r => {
    if (!r.shift || !isMissing(r)) return r;
    const [from, to] = r.shift.split("–");
    const other = rows.find(o => o !== r && o.date === r.date && o.clockIn && o.clockOut
      && Date.parse(o.clockIn) < at(r.date, to) && Date.parse(o.clockOut) > at(r.date, from));
    return other ? { ...r, flag: "" as const, countedAt: other.branch } : r;
  });
}

const isMissing = (r: AttendanceLogRow) => r.flag === "ไม่ได้ลงเวลา" || r.flag === "ลืมสแกนออก";

/** Days are counted once even when someone worked two branches that day. */
function monthStats(rows: AttendanceLogRow[]) {
  const late = rows.filter(r => (r.counted?.lateMinutes ?? 0) > 0);
  return {
    days: new Set(rows.filter(r => r.clockIn).map(r => r.date)).size,
    lateDays: new Set(late.map(r => r.date)).size,
    lateMinutes: late.reduce((v, r) => v + (r.counted?.lateMinutes ?? 0), 0),
    missing: rows.filter(isMissing).length,
    otHours: rows.reduce((v, r) => v + (r.otHours ?? 0), 0),
  };
}

export interface ProfileShift { id: string; staffId: string; branch: string; date: string; startTime: string; endTime: string }
/** countedAt: this shift's time was entered under another branch that day. */
export type ProfileLog = AttendanceLogRow & { branch: string; countedAt?: string };

export interface StaffProfileData {
  id: string;
  key: string;
  name: string;
  phone: string | null;
  avatarUrl: string | null;
  isActive: boolean;
  legalName: string | null;
  hasPin: boolean;
  pin: string | null;
  lastLoginAt: string | null;
  firstShift: string | null;
  linkable: boolean;
  /** Active branch rows — where a shift can be added. */
  rows: { id: string; branchId: string; branch: string }[];
  branches: BranchLite[];
  today: string;
  month: string;
  status: TodayStatus;
  todaySlots: TodaySlot[];
  nextOff: string | null;
  /** วันหยุดประจำ, 0 = Sunday. */
  weeklyOff: number[];
  stats: ReturnType<typeof monthStats>;
  jobs: number;
  shifts: ProfileShift[];
  logs: ProfileLog[];
  pay: {
    payType: PayTypeKey;
    baseSatang: number;
    payCadence: PayCadenceKey;
    otRateSatang: number | null;
    otPerHourSatang: number;
    holidaySatang: number;
    normalWorkMinutes: number;
    /** Social security: null = not deducted. */
    sso: SsoSetting | null;
    lines: PayslipLine[];
    pendingDays: number;
    /** Null for a future month. */
    balance: PayBalance | null;
    /** Salary / advances recorded for the month, oldest first. */
    payments: SalaryPayment[];
    /** The figures come from the month's pay slip. */
    fromSlip: boolean;
    history: { at: string; from: number; to: number }[];
    slips: { month: string; netSatang: number; status: string }[];
  } | null;
}

export async function staffProfile(staffId: string, month: string, canSeePay: boolean): Promise<StaffProfileData | null> {
  const ids = await personRowIds(staffId);
  if (!ids.length) return null;
  const today = bangkokTodayStr();
  const { start, end } = bangkokMonthRange(month);
  const monthEnd = ymdOf(end);
  const thisMonth = today.slice(0, 7);

  const [main, rows, branchRows, vendors] = await Promise.all([
    mainRowOf(ids),
    prisma.staff.findMany({
      where: { id: { in: ids } },
      orderBy: { branch: BRANCH_ORDER },
      select: { id: true, branchId: true, isActive: true, lastLoginAt: true, branch: { select: { name: true } } },
    }),
    prisma.branch.findMany({ where: { isActive: true }, orderBy: BRANCH_ORDER, select: { id: true, name: true } }),
    canSeePay
      ? prisma.vendor.findMany({ where: { staffId: { in: ids }, legalName: { not: null } }, select: { legalName: true }, take: 1 })
      : Promise.resolve([]),
  ]);
  if (!main) return null;
  const key = personKeyOf(main);
  const branchOf = new Map(rows.map(r => [r.id, shortBranch(r.branch.name)]));
  const logsBetween = async (from: string, to: string): Promise<ProfileLog[]> =>
    settleMoves((await Promise.all(rows.map(r => logFor(r.branchId, from, to, r.id))))
      .flatMap((l, i) => l.rows.map(x => ({ ...x, branch: branchOf.get(rows[i].id)! }))));

  const past = month <= thisMonth;
  const [logs, todayLogs, shifts, future, first, jobs, draft, slips, audits, sso] = await Promise.all([
    past ? logsBetween(month + "-01", month === thisMonth ? today : monthEnd) : Promise.resolve([]),
    month === thisMonth ? Promise.resolve(null) : logsBetween(today, today),
    prisma.staffShift.findMany({
      where: { staffId: { in: ids }, date: { gte: start, lte: end } },
      orderBy: [{ date: "asc" }, { startTime: "asc" }],
      select: { id: true, staffId: true, date: true, startTime: true, endTime: true },
    }),
    prisma.staffShift.findMany({
      where: { staffId: { in: ids }, date: { gte: new Date(nextDay(today) + "T00:00:00Z") } },
      select: { date: true },
    }),
    prisma.staffShift.findFirst({ where: { staffId: { in: ids } }, orderBy: { date: "asc" }, select: { date: true } }),
    prisma.booking.count({ where: { staffId: { in: ids }, status: "COMPLETED", date: { gte: start, lte: end } } }),
    canSeePay && past ? buildPayslipDrafts([ids], month, today).then(r => r[0]) : Promise.resolve(null),
    canSeePay
      ? prisma.payslip.findMany({
          where: { OR: [{ personKey: key }, { staffIds: { hasSome: ids } }] },
          orderBy: { month: "desc" }, take: 36,
          select: { month: true, netSatang: true, lines: true, paidDailySatang: true, status: true, updatedAt: true },
        })
      : Promise.resolve([]),
    canSeePay
      ? prisma.financeAudit.findMany({
          where: { entity: "STAFF_PAY", recordId: main.id }, orderBy: { createdAt: "desc" }, take: 20,
          select: { createdAt: true, before: true, after: true },
        })
      : Promise.resolve([]),
    canSeePay ? ssoSettings(ids) : Promise.resolve(new Map<string, SsoSetting>()),
  ]);

  const todaySlots = todayOf(todayLogs ?? logs, today);
  const slip = slips.find(s => s.month === month && slipIsFinal(s)) ?? null;
  const base = (j: unknown) => (j as { baseSatang?: number } | null)?.baseSatang ?? 0;
  const lastLogin = rows.map(r => r.lastLoginAt).filter(d => d !== null).sort((a, b) => b.getTime() - a.getTime())[0];

  return {
    id: main.id, key, name: main.name, phone: main.phone, avatarUrl: main.avatarUrl,
    isActive: rows.some(r => r.isActive),
    legalName: vendors[0]?.legalName ?? null,
    hasPin: !!main.passcodeHash,
    pin: main.passcodeHash ? decryptPin(main.passcodeEnc) : null,
    lastLoginAt: lastLogin?.toISOString() ?? null,
    firstShift: first ? ymdOf(first.date) : null,
    linkable: key !== main.id,
    rows: rows.filter(r => r.isActive).map(r => ({ id: r.id, branchId: r.branchId, branch: branchOf.get(r.id)! })),
    branches: branchRows.map(b => ({ id: b.id, name: shortBranch(b.name) })),
    today, month,
    status: todayStatus(todaySlots, nowHm()),
    todaySlots,
    nextOff: nextOff(future.map(x => ymdOf(x.date)), today),
    weeklyOff: main.weeklyOff,
    stats: monthStats(logs),
    jobs,
    shifts: shifts.map(s => ({
      id: s.id, staffId: s.staffId, branch: branchOf.get(s.staffId)!, date: ymdOf(s.date), startTime: s.startTime, endTime: s.endTime,
    })),
    logs: logs.sort((a, b) => b.date.localeCompare(a.date) || (b.shift ?? "").localeCompare(a.shift ?? "")),
    pay: canSeePay ? {
      payType: main.payType, baseSatang: main.baseSatang, payCadence: main.payCadence,
      otRateSatang: main.otRateSatang, otPerHourSatang: otRatePerHourSatang(main),
      holidaySatang: holidayPaySatang(main), normalWorkMinutes: main.normalWorkMinutes, sso: ssoOf(sso, ids),
      lines: draft?.lines ?? [],
      pendingDays: draft?.pendingDays.filter(d => d <= today).length ?? 0,
      balance: draft ? payBalance(draft, slipFigures(slip)) : null,
      payments: draft?.salaryPayments ?? [],
      fromSlip: !!slip,
      history: audits.map(a => ({ at: a.createdAt.toISOString(), from: base(a.before), to: base(a.after) }))
        .filter(a => a.from !== a.to).slice(0, 5),
      slips: slips.slice(0, 6).map(s => ({ month: s.month, netSatang: s.netSatang, status: s.status })),
    } : null,
  };
}
