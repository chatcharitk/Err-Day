import { createHash } from "crypto";
import { isDeepStrictEqual } from "node:util";
import { prisma } from "@/lib/prisma";
import type { Prisma, Staff } from "@/generated/prisma/client";
import { lineEarnings } from "@/lib/commission-rules";
import { COMMISSION_LINES } from "@/lib/commission";
import { paidPerDay } from "@/lib/payslip-shared";
import { validDay, workMinutes, countedTimes, shiftWindowOf, autoOtHours, type CountedTimes } from "@/lib/finance-math";

type DB = Prisma.TransactionClient;
type PayConfig = Pick<Staff, "payType" | "baseSatang" | "otRateSatang">;
export function otRatePerHourSatang(s: PayConfig): number {
  return (
    s.otRateSatang ??
    (s.baseSatang <= 0
      ? 0
      : s.baseSatang / (paidPerDay(s.payType) ? 8 : 240))
  );
}
export function otPaySatang(s: PayConfig, hours: number): number {
  return Math.round(otRatePerHourSatang(s) * hours);
}
/**
 * OT วันหยุด (owner's rule, 4 Dec 2026): working on one's own day off earns one
 * extra day's pay — monthly salary ÷ 30, or one daily wage — on top of the
 * usual OT past normal hours. 0 while no base pay is set.
 */
export function holidayPaySatang(s: Pick<Staff, "payType" | "baseSatang">): number {
  if (s.baseSatang <= 0) return 0;
  return paidPerDay(s.payType) ? s.baseSatang : Math.round(s.baseSatang / 30);
}
export const HOLIDAY_OT_LABEL = "OT วันหยุด (+1 แรง)";
export function bangkokDayRange(day: string) {
  if (!validDay(day)) throw new Error("วันที่ไม่ถูกต้อง");
  return {
    start: new Date(day + "T00:00:00Z"),
    end: new Date(day + "T23:59:59.999Z"),
  };
}
export function bangkokTodayStr() {
  return new Date(Date.now() + 7 * 3600000).toISOString().slice(0, 10);
}
export function bangkokDayNoon(day: string) {
  bangkokDayRange(day);
  return new Date(day + "T12:00:00Z");
}
export function bangkokMonthRange(month: string) {
  if (!/^\d{4}-\d{2}$/.test(month) || !validDay(month + "-01"))
    throw new Error("เดือนไม่ถูกต้อง");
  const [y, m] = month.split("-").map(Number);
  const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return {
    start: new Date(month + "-01T00:00:00Z"),
    end: new Date(`${month}-${lastDay}T23:59:59.999Z`),
    lastDay,
  };
}
export function payrollExpenseMarker(staffId: string, month: string) {
  return `[PAYROLL:${staffId}:${month}]`;
}
export interface PayrollBooking {
  id: string;
  time: string;
  customer: string;
  service: string;
  addons: string;
  status: string;
  primary: boolean;
  commissionSatang: number;
  /** Tip entered on the booking (primary stylist, completed jobs only). */
  tipSatang: number;
  source: string;
}
export interface PayrollCalculation {
  bookings: PayrollBooking[];
  normalWorkMinutes: number;
  workedMinutes: number | null;
  clockIn: string | null;
  clockOut: string | null;
  breakMinutes: number;
  attendanceNotes: string;
  /** Planned shift that day ("HH:mm"); absent on snapshots taken before 30 Nov 2026. */
  shiftStart?: string | null;
  shiftEnd?: string | null;
  /** Clock times as counted against the shift (early arrival → shift start, 15-min
   *  grace + 30-min blocks after the shift end). AUTO OT is computed from these. */
  counted?: CountedTimes | null;
  otMode: string;
  /** OT hours past normal hours (the holiday day is not counted in hours). */
  otHours: number;
  otRateSatang: number;
  /** All OT pay: otHours × otRateSatang, plus holidaySatang on an OT วันหยุด day. */
  otSatang: number;
  /** Worked on their day off (absent on snapshots before 4 Dec 2026 = false). */
  holidayOt?: boolean;
  /** The extra day's pay for OT วันหยุด, already inside otSatang. */
  holidaySatang?: number;
  commissionSatang: number;
  /** Sum of the day's booking tips. Older snapshots lack it (treat as 0). */
  bookingTipSatang: number;
  /** Extra tip entered on the payroll review (outside any booking). */
  tipSatang: number;
  /** ค่าเดินทาง. Older snapshots lack it (treat as 0). */
  travelSatang: number;
  adjustmentSatang: number;
  adjustmentReason: string;
  totalSatang: number;
}
export interface StaffPayoutRow extends PayrollCalculation {
  staffId: string;
  name: string;
  payType: Staff["payType"];
  baseSatang: number;
  payCadence: Staff["payCadence"];
  completedCount: number;
  calculatedCommissionSatang: number;
  commissionOverridden: boolean;
  worked: boolean;
  status: "PENDING" | "PAID";
  paidAt: string | null;
  expenseId: string | null;
  sourceToken: string;
  revision: number;
  /** What one OT วันหยุด day would pay this person (for the toggle preview). */
  holidayDaySatang: number;
  shifts: string[];
  legacySnapshot: boolean;
  changedSincePaid: boolean;
  warnings: string[];
}
/**
 * The stylist's own commission for a completed booking. Treatment commission
 * (Davines ฿70 / PJOLI ฿60) is now recorded through ค่าเชียร์, so a commission
 * typed on the booking by hand before the เชียร์ button existed must not be paid
 * on top of it — the cheer amounts are taken off the booking's figure (never below 0).
 */
export function ownCommissionSatang(
  b: {
    commissionSatang: number | null;
    service: { commissionSatang: number };
    addons: { addon: { commissionSatang: number } }[];
    cheers?: { amountSatang: number }[];
  },
): number {
  const base =
    b.commissionSatang ??
    b.service.commissionSatang + b.addons.reduce((v, a) => v + a.addon.commissionSatang, 0);
  const cheer = (b.cheers ?? []).reduce((v, c) => v + c.amountSatang, 0);
  return Math.max(0, base - cheer);
}

type PaidBooking = Parameters<typeof ownCommissionSatang>[0] & {
  staffId: string | null;
  commissionLines: { label: string; amountSatang: number; shares: { staffId: string; amountSatang: number }[] }[];
};
/** Who has a part in a booking's pay: its stylist, its helpers, or anyone sharing its commission. */
export const worksOn = (b: { staffId: string | null; extraStaff: { staffId: string }[]; commissionLines: PaidBooking["commissionLines"] }, staffId: string) =>
  b.staffId === staffId || b.extraStaff.some((e) => e.staffId === staffId) || b.commissionLines.some((l) => l.shares.some((s) => s.staffId === staffId));

/**
 * What one person earns in ค่าคอม from a finished booking. A bill split into
 * lines (lib/commission) pays each line to whoever did it; an older booking
 * pays its single amount to the main stylist.
 */
export function commissionFor(b: PaidBooking, staffId: string, legacySource: string): { amountSatang: number; source: string } {
  const primary = b.staffId === staffId;
  if (!b.commissionLines.length) return { amountSatang: primary ? ownCommissionSatang(b) : 0, source: legacySource };
  const { amountSatang, parts } = lineEarnings(b.commissionLines, staffId, primary);
  return { amountSatang, source: parts.join(" · ") || "ค่าคอมแยกตามบริการ" };
}

/** Payroll source label of a ค่าเชียร์ line — excluded from job counts. */
export const CHEER_SOURCE = "ค่าเชียร์";

type CheerBooking = {
  id: string; startTime: string; endTime: string; status: string;
  customer: { name: string };
  cheers: { staffId: string; quantity: number; amountSatang: number; service: { name: string; nameTh: string } }[];
};
/** ค่าเชียร์ lines a staff member earns from these bookings (completed sales only). */
export function cheerLines(bookings: CheerBooking[], staffId: string): PayrollBooking[] {
  return bookings.flatMap((b) =>
    b.status !== "COMPLETED"
      ? []
      : b.cheers
          .filter((c) => c.staffId === staffId)
          .map((c, i) => ({
            id: `${b.id}:cheer:${i}`,
            time: `${b.startTime}–${b.endTime}`,
            customer: b.customer.name,
            service: `เชียร์ ${c.service.nameTh || c.service.name}${c.quantity > 1 ? ` ×${c.quantity}` : ""}`,
            addons: "",
            status: b.status,
            primary: true,
            commissionSatang: c.amountSatang,
            tipSatang: 0,
            source: CHEER_SOURCE,
          })),
  );
}

const CHEERS_INCLUDE = {
  select: { staffId: true, quantity: true, amountSatang: true, service: { select: { name: true, nameTh: true } } },
} as const;

export async function computeBranchDailyPayout(
  branchId: string,
  dateStr: string,
  db: DB = prisma,
): Promise<StaffPayoutRow[]> {
  const { start, end } = bangkokDayRange(dateStr);
  const [staff, bookings, payouts, attendance, shifts, punches] = await Promise.all([
    db.staff.findMany({
      where: {
        OR: [
          { branchId, isActive: true },
          {
            dailyPayouts: {
              some: { branchId, date: { gte: start, lte: end } },
            },
          },
          { bookings: { some: { branchId, date: { gte: start, lte: end } } } },
          { cheers: { some: { booking: { branchId, date: { gte: start, lte: end } } } } },
          { commissionShares: { some: { line: { booking: { branchId, date: { gte: start, lte: end } } } } } },
          {
            bookingStaff: {
              some: { booking: { branchId, date: { gte: start, lte: end } } },
            },
          },
        ],
      },
      orderBy: { name: "asc" },
    }),
    db.booking.findMany({
      where: { branchId, date: { gte: start, lte: end } },
      include: {
        service: true,
        customer: { select: { name: true } },
        addons: { include: { addon: true } },
        extraStaff: true,
        cheers: CHEERS_INCLUDE,
        commissionLines: COMMISSION_LINES,
      },
      orderBy: [{ startTime: "asc" }, { id: "asc" }],
    }),
    db.staffDailyPayout.findMany({
      where: { branchId, date: { gte: start, lte: end } },
    }),
    db.staffAttendance.findMany({
      where: {
        date: { gte: start, lte: end },
        staff: {
          OR: [
            { branchId },
            {
              dailyPayouts: {
                some: { branchId, date: { gte: start, lte: end } },
              },
            },
          ],
        },
      },
    }),
    db.staffShift.findMany({
      where: {
        date: { gte: start, lte: end },
        staff: {
          OR: [
            { branchId },
            {
              dailyPayouts: {
                some: { branchId, date: { gte: start, lte: end } },
              },
            },
          ],
        },
      },
      orderBy: { startTime: "asc" },
    }),
    // QR clock-in punches (desk "ลงเวลา") — an IN with no attendance row yet = ลืมลงเวลาออก.
    db.clockPunch.findMany({
      where: { branchId, kind: "IN", date: { gte: start, lte: end } },
      orderBy: { at: "asc" },
    }),
  ]);
  const expenseIds = payouts.flatMap((p) => (p.expenseId ? [p.expenseId] : []));
  const linkedExpenses = expenseIds.length
    ? await db.expense.findMany({
        where: { id: { in: expenseIds } },
        select: { id: true, status: true, totalAmount: true },
      })
    : [];
  return staff.map((s) => {
    const payout = payouts.find((p) => p.staffId === s.id);
    const att = attendance.find((a) => a.staffId === s.id);
    const openIn = att ? undefined : punches.find((p) => p.staffId === s.id);
    const details: PayrollBooking[] = bookings
      .filter((b) => worksOn(b, s.id))
      .map((b): PayrollBooking => {
        const primary = b.staffId === s.id;
        const pay = commissionFor(b, s.id, b.commissionSatang == null ? "เรตบริการเดิม" : "ค่ามือที่บันทึกในบุ๊กกิ้ง");
        return {
          id: b.id,
          time: `${b.startTime}–${b.endTime}`,
          customer: b.customer.name,
          service: b.service.nameTh || b.service.name,
          addons: b.addons
            .map((a) => a.addon.nameTh || a.addon.name)
            .join(", "),
          status: b.status,
          primary,
          commissionSatang:
            b.status === "COMPLETED" ? pay.amountSatang : 0,
          tipSatang: b.status === "COMPLETED" && primary ? b.tipSatang : 0,
          source: pay.source,
        };
      })
      .concat(cheerLines(bookings, s.id));
    const minutes = att
      ? workMinutes(att.clockIn, att.clockOut, att.breakMinutes)
      : null;
    const plan = shiftWindowOf(shifts.filter((a) => a.staffId === s.id));
    const counted = att
      ? countedTimes(dateStr, att.clockIn, att.clockOut, att.breakMinutes, plan)
      : null;
    const otMode = payout?.otMode ?? "AUTO";
    const hours =
      otMode === "MANUAL"
        ? (payout?.otHours ?? 0)
        : counted == null
          ? 0
          : autoOtHours(counted.countedMinutes, s.normalWorkMinutes);
    const holidayOt = payout?.holidayOt ?? false;
    const holidaySatang = holidayOt ? holidayPaySatang(s) : 0;
    const calculatedCommissionSatang = details.reduce(
      (v, b) => v + b.commissionSatang,
      0,
    );
    const commissionOverridden =
      payout?.status !== "PAID" && payout?.commissionSatang != null;
    const bookingTipSatang = details.reduce((v, b) => v + b.tipSatang, 0);
    const live: PayrollCalculation = {
      bookings: details,
      normalWorkMinutes: s.normalWorkMinutes,
      workedMinutes: minutes,
      clockIn: (att?.clockIn ?? openIn?.at)?.toISOString() ?? null,
      clockOut: att?.clockOut.toISOString() ?? null,
      breakMinutes: att?.breakMinutes ?? 0,
      attendanceNotes: att?.notes ?? "",
      shiftStart: plan?.start ?? null,
      shiftEnd: plan?.end ?? null,
      counted,
      otMode,
      otHours: hours,
      otRateSatang: otRatePerHourSatang(s),
      otSatang: otPaySatang(s, hours) + holidaySatang,
      holidayOt,
      holidaySatang,
      commissionSatang: payout?.commissionSatang ?? calculatedCommissionSatang,
      bookingTipSatang,
      tipSatang: payout?.tipSatang ?? 0,
      travelSatang: payout?.travelSatang ?? 0,
      adjustmentSatang: payout?.adjustmentSatang ?? 0,
      adjustmentReason: payout?.adjustmentReason ?? "",
      totalSatang: 0,
    };
    live.totalSatang =
      live.commissionSatang +
      live.otSatang +
      live.bookingTipSatang +
      live.tipSatang +
      live.travelSatang +
      live.adjustmentSatang;
    const paid = payout?.status === "PAID";
    const snapshot =
      payout?.calculation as unknown as PayrollCalculation | null;
    const calc: PayrollCalculation = paid
      ? snapshot
        ? {
            ...snapshot,
            bookingTipSatang: snapshot.bookingTipSatang ?? 0,
            travelSatang: snapshot.travelSatang ?? 0,
          }
        : {
          ...live,
          commissionSatang: payout.commissionSatang ?? 0,
          otSatang: payout.otSatang ?? 0,
          bookingTipSatang: payout.bookingTipSatang ?? 0,
          totalSatang:
            (payout.commissionSatang ?? 0) +
            (payout.otSatang ?? 0) +
            (payout.bookingTipSatang ?? 0) +
            payout.tipSatang +
            payout.travelSatang +
            payout.adjustmentSatang,
        }
      : live;
    const linkedExpense = linkedExpenses.find(
      (e) => e.id === payout?.expenseId,
    );
    const warnings: string[] = [];
    if (payout?.expenseId && !linkedExpense)
      warnings.push(
        "ไม่พบรายจ่ายที่เคยเชื่อม สามารถลงรายจ่ายใหม่จากยอดจ่ายเดิมได้",
      );
    if (linkedExpense && linkedExpense.totalAmount !== calc.totalSatang)
      warnings.push(
        "ยอดรายจ่ายเดิมไม่ตรงกับค่าตอบแทนที่บันทึก กรุณาตรวจและเปิดแก้ก่อนส่งบัญชี",
      );
    if (linkedExpense?.status === "VOIDED")
      warnings.push(
        "รายจ่ายที่เชื่อมถูกยกเลิกแล้ว กรุณาตรวจประวัติและเปิดแก้ค่าตอบแทน",
      );
    if (!att && !paid && openIn)
      warnings.push(
        `ลืมลงเวลาออก — สแกนเข้า ${openIn.at.toLocaleTimeString("th-TH", { timeZone: "Asia/Bangkok", hour: "2-digit", minute: "2-digit" })} แต่ยังไม่สแกนออก กรุณากรอกเวลาออก`,
      );
    else if (!att && !paid) warnings.push("ยังไม่ยืนยันเวลาเข้า–ออกจริง");
    if (att && !paid && otMode === "AUTO" && counted) {
      if (!plan)
        warnings.push("ไม่มีกะวันนี้ — OT คิดจากเวลาเข้า–ออกจริงทั้งหมด (ถ้ามีกะ ให้จัดกะย้อนหลังก่อน)");
      else if (counted.basis === "ACTUAL")
        warnings.push(`เวลาเข้า–ออกไม่ตรงกับกะ ${plan.start}–${plan.end} — OT คิดจากเวลาจริง กรุณาตรวจกะ`);
      else if (counted.earlyMinutes >= 30)
        warnings.push(`มาก่อนกะ ${counted.earlyMinutes} นาที — นับจาก ${plan.start} ตามกะ (ถ้าให้มาทำงานจริง ให้แก้กะก่อน)`);
    }
    if (hours > 0 && live.otRateSatang === 0)
      warnings.push("ยังไม่มีเรต OT — ตั้งค่าก่อนยืนยันจ่าย");
    if (holidayOt && !paid && holidaySatang === 0)
      warnings.push("ยังไม่ได้ตั้งเงินเดือน — OT วันหยุดเป็น ฿0 กรุณาตั้งค่าก่อนยืนยันจ่าย");
    if (
      details.some(
        (b) =>
          b.status === "COMPLETED" && b.primary && b.source === "เรตบริการเดิม",
      )
    )
      warnings.push("มีงานเก่าที่ใช้เรตบริการปัจจุบัน กรุณาตรวจค่ามือ");
    // Includes all source data, so changing any booking, attendance or payroll setting requires a fresh review.
    const sourceToken = createHash("sha256")
      .update(
        JSON.stringify({
          live,
          linkedExpense,
          revision: payout?.revision ?? 0,
          status: payout?.status ?? "PENDING",
          staff: {
            name: s.name,
            branchId: s.branchId,
            base: s.baseSatang,
            payType: s.payType,
          },
        }),
      )
      .digest("hex");
    return {
      ...calc,
      staffId: s.id,
      name: s.name,
      payType: s.payType,
      baseSatang: s.baseSatang,
      payCadence: s.payCadence,
      completedCount: calc.bookings.filter(
        (b) => b.status === "COMPLETED" && b.primary && b.source !== CHEER_SOURCE,
      ).length,
      calculatedCommissionSatang,
      commissionOverridden,
      worked: minutes != null && minutes > 0,
      status: payout?.status ?? "PENDING",
      paidAt: payout?.paidAt?.toISOString() ?? null,
      expenseId: linkedExpense?.id ?? null,
      revision: payout?.revision ?? 0,
      holidayDaySatang: holidayPaySatang(s),
      sourceToken,
      shifts: shifts
        .filter((a) => a.staffId === s.id)
        .map((a) => `${a.startTime}–${a.endTime}`),
      legacySnapshot: paid && !snapshot,
      changedSincePaid: !!(
        paid &&
        snapshot &&
        // Snapshots taken before booking tips existed lack tipSatang.
        !isDeepStrictEqual(
          snapshot.bookings.map((b) => ({ ...b, tipSatang: b.tipSatang ?? 0 })),
          details,
        )
      ),
      warnings,
    };
  });
}
export async function computeBranchMonthlyPayout(
  branchId: string,
  month: string,
) {
  const { start, end } = bangkokMonthRange(month);
  const [payouts, attendance] = await Promise.all([
    prisma.staffDailyPayout.findMany({
      where: { branchId, date: { gte: start, lte: end } },
      include: { staff: { select: { name: true } } },
      orderBy: { date: "asc" },
    }),
    prisma.staffAttendance.findMany({
      where: {
        staff: {
          OR: [
            { branchId },
            {
              dailyPayouts: {
                some: { branchId, date: { gte: start, lte: end } },
              },
            },
          ],
        },
        date: { gte: start, lte: end },
      },
    }),
  ]);
  const ids = [
    ...new Set([
      ...payouts.map((p) => p.staffId),
      ...attendance.map((a) => a.staffId),
    ]),
  ];
  const staff = await prisma.staff.findMany({
    where: { id: { in: ids } },
    select: { id: true, name: true },
  });
  return staff.map((s) => {
    const days = payouts.filter((p) => p.staffId === s.id);
    const paid = days.filter((p) => p.status === "PAID");
    const sum = (
      key:
        | "commissionSatang"
        | "otSatang"
        | "bookingTipSatang"
        | "tipSatang"
        | "travelSatang"
        | "adjustmentSatang",
    ) => paid.reduce((v, p) => v + (p[key] ?? 0), 0);
    return {
      staffId: s.id,
      name: s.name,
      daysPaid: paid.length,
      daysPending: days.length - paid.length,
      workedDays: attendance.filter((a) => a.staffId === s.id).length,
      workedMinutes: attendance
        .filter((a) => a.staffId === s.id)
        .reduce(
          (v, a) => v + workMinutes(a.clockIn, a.clockOut, a.breakMinutes),
          0,
        ),
      commissionSatang: sum("commissionSatang"),
      otSatang: sum("otSatang"),
      tipSatang: sum("tipSatang") + sum("bookingTipSatang"),
      travelSatang: sum("travelSatang"),
      adjustmentSatang: sum("adjustmentSatang"),
      totalSatang:
        sum("commissionSatang") +
        sum("otSatang") +
        sum("bookingTipSatang") +
        sum("tipSatang") +
        sum("travelSatang") +
        sum("adjustmentSatang"),
      missingExpenseCount: paid.filter((p) => !p.expenseId).length,
    };
  });
}
