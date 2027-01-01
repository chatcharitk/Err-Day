import { prisma } from "@/lib/prisma";
import { bangkokMonthRange } from "@/lib/payroll";
import type { StaffDailyPayout } from "@/generated/prisma/client";
import type { PayslipLine, SalaryPayment } from "@/lib/payslip-shared";
import { ssoLine, ssoSupportLine, ssoWageOf, type SsoSetting } from "@/lib/sso";
import { ssoOf, ssoSettings } from "@/lib/sso-enrolled";

export * from "@/lib/payslip-shared";

/**
 * Monthly pay slips. A draft is assembled from what the system knows — the
 * configured base pay and the CONFIRMED (PAID) daily payroll — then the owner
 * reviews/edits it and issues it. See the Payslip model for the lifecycle.
 */
const day = (d: Date) => d.toISOString().slice(0, 10); // rows are stored at UTC noon of their Bangkok day
const baht = (s: number) => (s / 100).toLocaleString("th-TH", { maximumFractionDigits: 2 });

export interface PayslipDraft {
  lines: PayslipLine[];
  /** Earnings already paid out day by day (confirmed daily payroll). */
  paidDailySatang: number;
  /** Days in the month whose daily pay is not confirmed yet — not on the slip. */
  pendingDays: string[];
  /** Salary-category expenses recorded for this person in the month, for the owner to reconcile. */
  salaryPayments: SalaryPayment[];
  /** Social security setting from the staff profile; null = not deducted. */
  sso: SsoSetting | null;
}

export async function buildPayslipDraft(staffIds: string[], month: string): Promise<PayslipDraft> {
  return (await buildPayslipDrafts([staffIds], month))[0];
}

/**
 * Same as buildPayslipDraft for several people in one round of queries.
 * `upTo` (YYYY-MM-DD) leaves daily-wage days after it out of the base — a
 * planned shift is not earned yet.
 */
export async function buildPayslipDrafts(groups: string[][], month: string, upTo?: string): Promise<PayslipDraft[]> {
  const { start, end } = bangkokMonthRange(month);
  const range = { gte: start, lte: end };
  const staffIds = groups.flat();
  const [staff, payouts, shifts, attendance, bookings, salary, sso] = await Promise.all([
    prisma.staff.findMany({ where: { id: { in: staffIds } }, select: { id: true, payType: true, baseSatang: true } }),
    prisma.staffDailyPayout.findMany({ where: { staffId: { in: staffIds }, date: range } }),
    prisma.staffShift.findMany({ where: { staffId: { in: staffIds }, date: range }, select: { staffId: true, date: true } }),
    prisma.staffAttendance.findMany({ where: { staffId: { in: staffIds }, date: range }, select: { staffId: true, date: true } }),
    prisma.booking.findMany({ where: { staffId: { in: staffIds }, date: range, status: "COMPLETED" }, select: { staffId: true, date: true } }),
    prisma.expense.findMany({
      where: { category: "salary", status: { not: "VOIDED" }, date: range, vendorRef: { staffId: { in: staffIds } } },
      select: {
        id: true, date: true, paidAt: true, totalAmount: true, notes: true, status: true, paymentMethod: true,
        vendorRef: { select: { staffId: true } },
      },
      orderBy: { date: "asc" },
    }),
    ssoSettings(staffIds),
  ]);

  return groups.map(ids => {
    const mine = <T extends { staffId: string | null }>(rows: T[]) => rows.filter(r => r.staffId && ids.includes(r.staffId));
    return assemble({
      staff: staff.filter(s => ids.includes(s.id)),
      payouts: mine(payouts), shifts: mine(shifts), attendance: mine(attendance), bookings: mine(bookings),
      salary: salary.filter(e => e.vendorRef?.staffId && ids.includes(e.vendorRef.staffId)),
      sso: ssoOf(sso, ids), month,
    }, upTo);
  });
}

interface DraftInput {
  staff: { id: string; payType: string; baseSatang: number }[];
  payouts: StaffDailyPayout[];
  shifts: { staffId: string; date: Date }[];
  attendance: { date: Date }[];
  bookings: { date: Date }[];
  salary: { id: string; date: Date; paidAt: Date | null; totalAmount: number; notes: string | null; status: string; paymentMethod: string | null }[];
  sso: SsoSetting | null;
  month: string;
}

function assemble({ staff, payouts, shifts, attendance, bookings, salary, sso, month }: DraftInput, upTo?: string): PayslipDraft {
  const lines: PayslipLine[] = [];

  // Base pay — from the row the person worked most shifts on this month.
  const shiftCount = (id: string) => shifts.filter(s => s.staffId === id).length;
  const base = staff.filter(s => s.baseSatang > 0).sort((a, b) => shiftCount(b.id) - shiftCount(a.id))[0];
  if (base?.payType === "MONTHLY_SALARY") {
    lines.push({ kind: "BASE", label: "เงินเดือน", amountSatang: base.baseSatang });
  } else if (base) {
    const days = new Set([...shifts.map(s => day(s.date)), ...attendance.map(a => day(a.date))].filter(d => !upTo || d <= upTo)).size;
    lines.push({ kind: "BASE", label: `${base.payType === "PART_TIME" ? "ค่าแรงพาร์ทไทม์" : "ค่าแรงรายวัน"} ${days} วัน × ฿${baht(base.baseSatang)}`, amountSatang: base.baseSatang * days });
  }

  // Confirmed daily payroll only. PAID rows carry their frozen commission/OT.
  const paid = payouts.filter(p => p.status === "PAID");
  const sum = (f: (p: typeof paid[number]) => number) => paid.reduce((s, p) => s + f(p), 0);
  const commission = sum(p => p.commissionSatang ?? 0);
  // OT วันหยุด sits inside otSatang; its own line on the slip (snapshot keeps the amount).
  const holiday = sum(p => (p.calculation as { holidaySatang?: number } | null)?.holidaySatang ?? 0);
  const ot = sum(p => p.otSatang ?? 0) - holiday;
  const tips = sum(p => p.tipSatang + (p.bookingTipSatang ?? 0));
  const travel = sum(p => p.travelSatang);
  const adjustment = sum(p => p.adjustmentSatang);
  if (commission) lines.push({ kind: "COMMISSION", label: "ค่าคอม / ค่ามือ", amountSatang: commission });
  if (ot) lines.push({ kind: "OT", label: "ค่าล่วงเวลา (OT)", amountSatang: ot });
  if (holiday) lines.push({ kind: "OT", label: "ค่าทำงานในวันหยุด (OT วันหยุด)", amountSatang: holiday });
  if (tips) lines.push({ kind: "TIP", label: "ทิป", amountSatang: tips });
  if (travel) lines.push({ kind: "TRAVEL", label: "ค่าเดินทาง", amountSatang: travel });
  if (adjustment) lines.push({ kind: "ADJUSTMENT", label: "ปรับเพิ่ม / ลด (รายวัน)", amountSatang: adjustment });
  const wage = ssoWageOf(lines);
  if (sso && wage > 0) {
    if (sso.support) lines.push(ssoSupportLine(sso.support));
    lines.push(ssoLine(wage, month, { employee: sso.employee }));
  }

  const paidDays = new Set(paid.map(p => day(p.date)));
  const pendingDays = [...new Set([
    ...payouts.filter(p => p.status !== "PAID").map(p => day(p.date)),
    ...bookings.map(b => day(b.date)).filter(d => !paidDays.has(d)),
  ])].sort();

  return {
    lines, sso,
    paidDailySatang: commission + ot + holiday + tips + travel + adjustment,
    pendingDays,
    salaryPayments: salary.map(e => ({
      id: e.id, date: day(e.date), amountSatang: e.totalAmount, notes: e.notes,
      // paidAt is a real moment: read it as a Bangkok day.
      paidDate: e.paidAt ? day(new Date(e.paidAt.getTime() + 7 * 3600000)) : null,
      confirmed: e.status === "CONFIRMED", paymentMethod: e.paymentMethod,
    })),
  };
}
