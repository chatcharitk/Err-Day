import test from "node:test";
import assert from "node:assert/strict";
import { parseSsoSetting, ssoContribution, ssoEmployer, ssoLine, ssoSupportLine, ssoWageOf } from "../src/lib/sso";
import { parseLines, payBalance, payslipTotals, type PayslipLine } from "../src/lib/payslip-shared";

const M = "2026-12";
test("5% in whole baht, with a floor and a ceiling", () => {
  const cases: [number, number][] = [[0, 0], [100_000, 8_300], [165_000, 8_300], [1_400_000, 70_000], [1_539_000, 77_000],
    [1_500_900, 75_000], [1_501_000, 75_100], [1_750_000, 87_500], [2_852_000, 87_500]];
  for (const [wage, want] of cases) assert.equal(ssoContribution(wage, M), want, String(wage));
});
test("the ceiling follows the slip's month", () => {
  assert.deepEqual(["2025-12", "2026-01", "2028-12", "2029-01", "2032-01"].map(m => ssoContribution(9_000_000, m)), [75_000, 87_500, 87_500, 100_000, 115_000]);
});
const pay: PayslipLine[] = [
  { kind: "BASE", label: "เงินเดือน", amountSatang: 1_400_000 }, { kind: "COMMISSION", label: "คอม", amountSatang: 139_000 },
  { kind: "OT", label: "OT", amountSatang: 338_331 }, { kind: "TIP", label: "ทิป", amountSatang: 27_000 },
  { kind: "TRAVEL", label: "รถ", amountSatang: 35_000 }, { kind: "ADJUSTMENT", label: "ปรับ", amountSatang: -5_000 },
];
test("only base and commission count as wage", () => assert.equal(ssoWageOf(pay), 1_539_000));
test("the net and the balance drop by the employee's share only", () => {
  const lines = [...pay, ssoLine(ssoWageOf(pay), M)];
  assert.equal(payslipTotals(pay).net - payslipTotals(lines).net, 77_000);
  const daily = 534_331;
  assert.equal(payBalance({ lines, paidDailySatang: daily, salaryPayments: [] }).remainingSatang, 1_400_000 - 77_000);
});
test("typed shares are kept, missing ones are worked out, bad input is refused", () => {
  const forged = { ...ssoLine(1_400_000, M), label: "x" };
  assert.deepEqual(parseLines([forged], M), [ssoLine(1_400_000, M)]);
  assert.deepEqual(parseLines([{ kind: "DEDUCTION", ssoWageSatang: 1_400_000 }], M), [ssoLine(1_400_000, M)]);
  const typed = parseLines([{ ...forged, amountSatang: 50_000, ssoEmployerSatang: 65_000 }], M)[0];
  assert.deepEqual([typed.label, typed.amountSatang, typed.ssoEmployerSatang], ["ประกันสังคม", 50_000, 65_000]);
  assert.equal(payslipTotals([...pay, typed]).deduction, 50_000);
  assert.throws(() => parseLines([{ ...forged, ssoEmployerSatang: -1 }], M));
  assert.throws(() => parseLines([{ ...forged, amountSatang: null }], M));
  assert.throws(() => parseLines([forged, forged], M));
  assert.throws(() => parseLines([{ ...forged, ssoWageSatang: -1 }], M));
  assert.equal("ssoWageSatang" in parseLines([{ kind: "DEDUCTION", label: "หัก", amountSatang: 5 }], M)[0], false);
});
test("the label shows the wage actually counted", () => {
  assert.deepEqual([150_000, 1_539_000, 1_900_000].map(w => ssoLine(w, M).label),
    ["ประกันสังคม 5% ของ ฿1,650 (ฐานขั้นต่ำ)", "ประกันสังคม 5% ของ ฿15,390", "ประกันสังคม 5% ของ ฿17,500 (ฐานสูงสุด)"]);
});
test("a person's setting: off, automatic, fixed, or refused", () => {
  assert.equal(parseSsoSetting(null), null);
  assert.deepEqual(parseSsoSetting({ employee: null, support: null }), {});
  assert.deepEqual(parseSsoSetting({ employee: 0, support: 50_000 }), { employee: 0, support: 50_000 });
  for (const bad of [true, "on", { employee: -1 }, { support: 1.5 }, { employee: "700" }, { employee: 1_000_001 }]) assert.throws(() => parseSsoSetting(bad));
});
test("the shop's help is income: 18,000 + 500 - 875, and the employer share stays equal", () => {
  const sso = ssoLine(1_800_000, M, { employee: 87_500 });
  const lines = [{ kind: "BASE" as const, label: "เงินเดือน", amountSatang: 1_800_000 }, ssoSupportLine(50_000), sso];
  assert.deepEqual(payslipTotals(lines), { gross: 1_850_000, deduction: 87_500, net: 1_762_500 });
  assert.equal(ssoWageOf(lines), 1_800_000);
  assert.equal(ssoEmployer(sso), 87_500);
  assert.equal(ssoEmployer(ssoLine(1_400_000, M, { employee: 60_000 })), 60_000);
});
