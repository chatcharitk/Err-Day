import test from "node:test";
import assert from "node:assert/strict";
import { isAdvance, payBalance, salaryBookDate, slipIsFinal, type PayslipLine } from "../src/lib/payslip-shared";

const lines: PayslipLine[] = [
  { kind: "BASE", label: "เงินเดือน", amountSatang: 1_400_000 },
  { kind: "COMMISSION", label: "คอม", amountSatang: 50_000 },
];
const draft = (...paid: number[]) => ({ lines, paidDailySatang: 50_000, salaryPayments: paid.map(amountSatang => ({ amountSatang, confirmed: true, notes: null as string | null })) });

test("daily pay is already paid, so only the base is left", () => {
  const b = payBalance(draft());
  assert.deepEqual([b.totalSatang, b.paidSatang, b.remainingSatang], [1_450_000, 50_000, 1_400_000]);
});
test("advances reduce what is left, down to a negative overpayment", () => {
  assert.equal(payBalance(draft(200_000, 100_000)).remainingSatang, 1_100_000);
  assert.equal(payBalance(draft(1_450_000)).remainingSatang, -50_000);
});
test("a draft expense is not money paid", () => {
  const d = { ...draft(), salaryPayments: [{ amountSatang: 200_000, confirmed: false, notes: null }] };
  assert.equal(payBalance(d).remainingSatang, 1_400_000);
});
test("the slip's prorated base and deductions win", () => {
  const b = payBalance(draft(280_000), { lines: [{ kind: "BASE", label: "6 วัน", amountSatang: 280_000 }], paidDailySatang: 0 });
  assert.equal(b.remainingSatang, 0);
});
test("an advance also listed as a slip deduction is not taken off twice", () => {
  const b = payBalance(draft(200_000), {
    lines: [...lines, { kind: "DEDUCTION", label: "หักเบิกล่วงหน้า", amountSatang: 200_000 }, { kind: "DEDUCTION", label: "ประกันสังคม", amountSatang: 70_000 }],
    paidDailySatang: 50_000,
  });
  assert.equal(b.remainingSatang, 1_130_000);
});
test("an advance deducted on the slip but never recorded stays deducted", () => {
  const slip = { lines: [...lines, { kind: "DEDUCTION" as const, label: "เบิกล่วงหน้า", amountSatang: 200_000 }], paidDailySatang: 50_000 };
  assert.equal(payBalance(draft(1_200_000), slip).remainingSatang, 0);
});
test("products taken on credit always stay deducted", () => {
  const slip = { lines: [...lines, { kind: "DEDUCTION" as const, label: "หักเบิกสินค้า", amountSatang: 50_000 }], paidDailySatang: 50_000 };
  assert.equal(payBalance(draft(), slip).remainingSatang, 1_350_000);
});
test("two advances on one slip line match by their notes", () => {
  const slip = { lines: [...lines, { kind: "DEDUCTION" as const, label: "เบิกล่วงหน้า", amountSatang: 300_000 }], paidDailySatang: 50_000 };
  const d = { ...draft(), salaryPayments: [100_000, 200_000].map(amountSatang => ({ amountSatang, confirmed: true, notes: "เงินเดือน ธันวาคม 2026 · เบิกล่วงหน้า · ก" })) };
  assert.equal(payBalance(d, slip).remainingSatang, 1_100_000);
});
test("a salary payment whose note mentions an advance is still salary", () => {
  assert.equal(isAdvance("เงินเดือน ธันวาคม 2026 · เบิกล่วงหน้า · ก"), true);
  assert.equal(isAdvance("เงินเดือน ธันวาคม 2026 · จ่ายเงินเดือน · ก · หักเบิกล่วงหน้าแล้ว"), false);
});
test("salary paid after the month is booked on its last day", () => {
  assert.equal(salaryBookDate("2026-12", "2026-12-19"), "2026-12-19");
  assert.equal(salaryBookDate("2026-11", "2026-12-02"), "2026-11-30");
  assert.equal(salaryBookDate("2027-02", "2027-03-01"), "2027-02-28");
});
test("a draft slip counts only if made after its month ended (Bangkok time)", () => {
  assert.equal(slipIsFinal({ status: "DRAFT", month: "2026-12", updatedAt: new Date("2026-12-31T16:00:00Z") }), false);
  assert.equal(slipIsFinal({ status: "ISSUED", month: "2026-12", updatedAt: new Date("2026-12-11T05:00:00Z") }), true);
  assert.equal(slipIsFinal({ status: "DRAFT", month: "2026-11", updatedAt: new Date("2026-11-30T17:30:00Z") }), true);
});
