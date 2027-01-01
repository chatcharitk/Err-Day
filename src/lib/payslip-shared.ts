/**
 * Pay-slip types and pure helpers — no database access, so client components
 * (the owner's slip editor) can import them. Data assembly lives in payslip.ts.
 */
import { SSO_MAX_TYPED, ssoLine } from "@/lib/sso";

export type PayslipLineKind =
  | "BASE" | "COMMISSION" | "OT" | "TIP" | "TRAVEL" | "ADJUSTMENT" | "OTHER" | "DEDUCTION";

/** ประเภท: what the base pay figure means. Everything but a salary is paid per day worked. */
export const PAY_TYPES = { MONTHLY_SALARY: "เงินเดือน", DAILY_WAGE: "รายวัน", PART_TIME: "พาร์ทไทม์" } as const;
export type PayTypeKey = keyof typeof PAY_TYPES;
export const paidPerDay = (payType: string) => payType !== "MONTHLY_SALARY";

/** รอบจ่าย: how often the base pay is handed over. */
export const PAY_CADENCES = { MONTHLY: "รายเดือน", WEEKLY: "รายสัปดาห์", DAILY: "รายวัน" } as const;
export type PayCadenceKey = keyof typeof PAY_CADENCES;

export interface PayslipLine {
  kind: PayslipLineKind;
  label: string;
  /** Satang. Positive for earnings and for deductions alike (DEDUCTION subtracts). */
  amountSatang: number;
  /** Social security line only: the wage it was worked out from (before the ceiling). */
  ssoWageSatang?: number;
  /** Social security line only: what the shop pays on top (not deducted). */
  ssoEmployerSatang?: number;
}

export const LINE_KIND_LABEL: Record<PayslipLineKind, string> = {
  BASE: "เงินเดือน / ค่าแรง",
  COMMISSION: "ค่าคอม / ค่ามือ",
  OT: "ค่าล่วงเวลา (OT)",
  TIP: "ทิป",
  TRAVEL: "ค่าเดินทาง",
  ADJUSTMENT: "ปรับเพิ่ม / ลด",
  OTHER: "รายได้อื่น",
  DEDUCTION: "รายการหัก",
};

export function payslipTotals(lines: PayslipLine[]) {
  const gross = lines.filter(l => l.kind !== "DEDUCTION").reduce((s, l) => s + l.amountSatang, 0);
  const deduction = lines.filter(l => l.kind === "DEDUCTION").reduce((s, l) => s + l.amountSatang, 0);
  return { gross, deduction, net: gross - deduction };
}

/** A salary-category expense paid to this person (advance, weekly wage or month-end salary). */
export interface SalaryPayment {
  id: string;
  /** Day it is booked on (decides the month). */
  date: string;
  /** Day the money left, when recorded. */
  paidDate: string | null;
  amountSatang: number;
  notes: string | null;
  /** False while the expense is still a draft. */
  confirmed: boolean;
  paymentMethod: string | null;
}

export interface PayBalance {
  totalSatang: number;
  /** Commission / OT / tips already paid out day by day. */
  paidDailySatang: number;
  /** Salary, weekly wages and advances already paid. */
  paidSalarySatang: number;
  paidSatang: number;
  /** Negative = paid more than the month's earnings on record. */
  remainingSatang: number;
}

/**
 * What a person has been paid for the month and what is left. Daily payroll
 * cancels out (earned = paid), so the rest is base pay minus salary payments.
 * `slip` = the month's pay slip when its figures are the agreed ones (the owner
 * may have prorated the base or added deductions there).
 */
export function payBalance(
  draft: { lines: PayslipLine[]; paidDailySatang: number; salaryPayments: Pick<SalaryPayment, "amountSatang" | "confirmed" | "notes">[] },
  slip?: { lines: PayslipLine[]; paidDailySatang: number } | null,
): PayBalance {
  const src = slip ?? draft;
  const paid = draft.salaryPayments.filter(p => p.confirmed);
  const sum = (xs: { amountSatang: number }[]) => xs.reduce((s, x) => s + x.amountSatang, 0);
  // An advance typed on the slip as a deduction AND recorded as an expense is the
  // same money: count it once. One never recorded as an expense stays deducted.
  const deducted = src.lines.filter(l => l.kind === "DEDUCTION" && /เบิกล่วงหน้า|เบิกเงิน/.test(l.label));
  const recorded = paid.filter(p => isAdvance(p.notes) || deducted.some(l => l.amountSatang === p.amountSatang));
  const base = payslipTotals(src.lines).net + Math.min(sum(deducted), sum(recorded)) - src.paidDailySatang;
  const paidSalary = sum(paid);
  return {
    totalSatang: base + draft.paidDailySatang,
    paidDailySatang: draft.paidDailySatang,
    paidSalarySatang: paidSalary,
    paidSatang: draft.paidDailySatang + paidSalary,
    remainingSatang: base - paidSalary,
  };
}

/** Saved as an advance (the owner's own note may also mention one on a salary payment). */
export const isAdvance = (notes: string | null) =>
  !!notes && notes.includes("เบิกล่วงหน้า") && !notes.includes(" · จ่ายเงินเดือน · ");

/**
 * Use the slip's figures once issued, or when the draft was made or edited after
 * its month ended. A draft made mid-month misses later shifts and pay changes.
 */
export const slipIsFinal = (slip: { status: string; month: string; updatedAt: Date }) =>
  slip.status === "ISSUED" || new Date(slip.updatedAt.getTime() + 7 * 3600000).toISOString().slice(0, 7) > slip.month;

/**
 * Day a salary payment is booked on: the day it was paid, but a month's salary
 * paid after the month ended belongs to that month's last day.
 */
export function salaryBookDate(month: string, paidDate: string): string {
  if (paidDate.slice(0, 7) <= month) return paidDate;
  const [y, m] = month.split("-").map(Number);
  return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
}

/** Validates lines coming from the admin editor. Throws a Thai message on bad input. */
export function parseLines(input: unknown, month: string): PayslipLine[] {
  if (!Array.isArray(input)) throw new Error("รายการไม่ถูกต้อง");
  const kinds = Object.keys(LINE_KIND_LABEL);
  if (input.filter(l => (l as Partial<PayslipLine>)?.ssoWageSatang !== undefined).length > 1) throw new Error("มีรายการประกันสังคมซ้ำ");
  return input.map((raw, i) => {
    const l = raw as Partial<PayslipLine>;
    if (l.ssoWageSatang !== undefined) {
      const wage = Number(l.ssoWageSatang);
      if (!Number.isFinite(wage) || wage < 0 || wage > 100_000_000) throw new Error("ค่าจ้างที่ใช้คิดประกันสังคมไม่ถูกต้อง");
      const typed = (v: unknown, who: string) => {
        if (v === undefined) return undefined;
        const n = Number(v);
        if (v === null || !Number.isFinite(n) || n < 0 || n > SSO_MAX_TYPED) throw new Error(`เงินสมทบประกันสังคมส่วนของ${who}ไม่ถูกต้อง`);
        return Math.round(n);
      };
      return ssoLine(Math.round(wage), month, { employee: typed(l.amountSatang, "พนักงาน"), employer: typed(l.ssoEmployerSatang, "ร้าน") });
    }
    const label = String(l.label ?? "").trim().slice(0, 120);
    const amount = Number(l.amountSatang);
    if (!kinds.includes(String(l.kind))) throw new Error(`ประเภทรายการที่ ${i + 1} ไม่ถูกต้อง`);
    if (!label) throw new Error(`กรุณาใส่ชื่อรายการที่ ${i + 1}`);
    if (!Number.isFinite(amount) || Math.abs(amount) > 100_000_000) throw new Error(`จำนวนเงินรายการที่ ${i + 1} ไม่ถูกต้อง`);
    if (l.kind !== "ADJUSTMENT" && amount < 0) throw new Error(`จำนวนเงินรายการที่ ${i + 1} ต้องไม่ติดลบ`);
    return { kind: l.kind as PayslipLineKind, label, amountSatang: Math.round(amount) };
  });
}

export function monthLabelTh(month: string): string {
  const [y, m] = month.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, 15)).toLocaleDateString("th-TH", { month: "long", year: "numeric", timeZone: "UTC" });
}
