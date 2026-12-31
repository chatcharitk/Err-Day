/**
 * Social security (ประกันสังคม มาตรา 33) on the pay slip. Pure — client
 * components import it. The employee's 5% is deducted; the shop pays the same
 * amount on top and sends both to the สปส. Separately, the shop may help the
 * person with it (SsoSetting.support), which is extra income on the slip.
 */
import type { PayslipLine } from "@/lib/payslip-shared";

const RATE_PERCENT = 5;
const MIN_WAGE = 165_000;
/** Highest monthly wage (satang) counted, from the month it applies. Newest first. */
const CEILINGS: [string, number][] = [
  ["2032-01", 2_300_000],
  ["2029-01", 2_000_000],
  ["2026-01", 1_750_000],
  ["", 1_500_000],
];

export const ssoCeiling = (month: string) => CEILINGS.find(([from]) => month >= from)![1];

/** The wage actually counted: never below the legal floor or above the ceiling. */
export const ssoBase = (wageSatang: number, month: string) =>
  wageSatang > 0 ? Math.min(Math.max(wageSatang, MIN_WAGE), ssoCeiling(month)) : 0;

/** One side's contribution in satang: whole baht, 50 satang and up rounds up. */
export function ssoContribution(wageSatang: number, month: string): number {
  return Math.round((ssoBase(wageSatang, month) * RATE_PERCENT) / 10_000) * 100;
}

/** Wage it is worked out from: base pay + commission. OT, tips, travel and adjustments are left out. */
export const ssoWageOf = (lines: Pick<PayslipLine, "kind" | "amountSatang">[]) =>
  lines.filter(l => l.kind === "BASE" || l.kind === "COMMISSION").reduce((s, l) => s + l.amountSatang, 0);

/** A person's setting, in satang per month. */
export interface SsoSetting {
  /** Fixed deduction; missing = 5% of the wage. */
  employee?: number;
  /** What the shop gives the person towards it: added to their pay, not the employer's legal share. */
  support?: number;
}
/** Most one side can be set to per month — catches a typing slip. */
export const SSO_MAX_TYPED = 1_000_000;

/** Checks a person's setting from the staff form: null = off. Throws a Thai message. */
export function parseSsoSetting(input: unknown): SsoSetting | null {
  if (input === null) return null;
  if (typeof input !== "object") throw new Error("ข้อมูลประกันสังคมไม่ถูกต้อง");
  const out: SsoSetting = {};
  for (const side of ["employee", "support"] as const) {
    const v = (input as Record<string, unknown>)[side];
    if (v === undefined || v === null) continue;
    if (typeof v !== "number" || !Number.isInteger(v) || v < 0 || v > SSO_MAX_TYPED) throw new Error("ยอดประกันสังคมไม่ถูกต้อง");
    out[side] = v;
  }
  return out;
}

/** `typed` = amounts the owner entered instead of the worked-out 5% (e.g. the accountant's figures). */
export function ssoLine(wageSatang: number, month: string, typed: { employee?: number; employer?: number } = {}): PayslipLine {
  const auto = ssoContribution(wageSatang, month);
  const employee = typed.employee ?? auto;
  const base = ssoBase(wageSatang, month);
  const baht = (base / 100).toLocaleString("th-TH", { maximumFractionDigits: 2 });
  return {
    kind: "DEDUCTION",
    // A typed amount is not 5% of the wage, so the label must not say it is.
    label: employee !== auto ? "ประกันสังคม" : `ประกันสังคม ${RATE_PERCENT}% ของ ฿${baht}${wageSatang > base ? " (ฐานสูงสุด)" : wageSatang < base ? " (ฐานขั้นต่ำ)" : ""}`,
    amountSatang: employee,
    ssoWageSatang: wageSatang,
    ssoEmployerSatang: typed.employer ?? employee,
  };
}

/** The shop's own share on a social security line. */
export const ssoEmployer = (l: PayslipLine) => l.ssoEmployerSatang ?? l.amountSatang;

/** The shop's help towards social security, as income on the slip. Not part of the wage it is worked out from. */
export const SSO_SUPPORT_LABEL = "ร้านช่วยค่าประกันสังคม";
export const ssoSupportLine = (amountSatang: number): PayslipLine => ({ kind: "OTHER", label: SSO_SUPPORT_LABEL, amountSatang });

export const findSso = (lines: PayslipLine[]) => lines.find(l => l.ssoWageSatang !== undefined) ?? null;
