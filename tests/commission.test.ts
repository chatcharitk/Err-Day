import test from "node:test";
import assert from "node:assert/strict";
import {
  lineEarnings, parseCommissionLines, percentCommission, rescaleShares, saleLine, splitEqually, swapService, totalOf,
  type CommissionLineInput,
} from "../src/lib/commission-rules";

const line = (o: Partial<CommissionLineInput> = {}): CommissionLineInput => ({
  label: "สี M", serviceId: "m", addonId: null, priceSatang: 0, quantity: 1, amountSatang: 48000, basis: "RATE", shares: [], ...o,
});

test("typed-in work earns 24% of its price", () => {
  for (const [price, pay] of [[3500, 840], [4000, 960], [1500, 360], [500, 120], [750, 180], [800, 192]]) {
    assert.equal(percentCommission(price * 100), pay * 100);
    assert.equal(saleLine({ name: "ดัด", price: price * 100, qty: 1, custom: true })?.amountSatang, pay * 100);
  }
});
test("what a till row earns", () => {
  assert.equal(saleLine({ name: "สี", price: 200000, qty: 2, serviceId: "m", rateSatang: 48000 })?.amountSatang, 96000);
  assert.equal(saleLine({ name: "ใช้แพ็ก", price: 0, qty: 1, serviceId: "m", rateSatang: 48000 })?.amountSatang, 48000);
  assert.equal(saleLine({ name: "สระ", price: 25000, qty: 1, serviceId: "w", rateSatang: 0 }), null);
  assert.equal(saleLine({ name: "ซื้อไว้", price: 200000, qty: 1, serviceId: "m", rateSatang: 48000, prepaid: true }), null);
  assert.equal(saleLine({ name: "ส่วนลด", price: -5000, qty: 1, custom: true }), null);
});
test("splits always add up", () => {
  assert.deepEqual(splitEqually(48000, ["a", "b"]).map(s => s.amountSatang), [24000, 24000]);
  assert.deepEqual(splitEqually(13500, ["a", "b"]).map(s => s.amountSatang), [6800, 6700]);
  for (const amount of [1, 99, 100, 13500, 48050, 76000]) for (const n of [1, 2, 3, 5]) {
    const ids = Array.from({ length: n }, (_, i) => `s${i}`);
    const shares = splitEqually(amount, ids);
    assert.equal(totalOf(shares), amount);
    assert.ok(shares.every(s => s.amountSatang >= 0));
    assert.equal(totalOf(rescaleShares(shares, 60000)), 60000);
  }
  assert.deepEqual(rescaleShares([{ staffId: "a", amountSatang: 30000 }, { staffId: "b", amountSatang: 18000 }], 60000).map(s => s.amountSatang), [37500, 22500]);
});
test("each person's part", () => {
  const lines = [line({ shares: [{ staffId: "a", amountSatang: 30000 }, { staffId: "b", amountSatang: 18000 }] }), line({ label: "ตัด", serviceId: "c", amountSatang: 13500 })];
  assert.equal(lineEarnings(lines, "a", true).amountSatang, 43500);
  assert.equal(lineEarnings(lines, "b", false).amountSatang, 18000);
  assert.equal(lineEarnings(lines, "z", false).amountSatang, 0);
});
test("changing the service", () => {
  const next = { serviceId: "l", label: "สี L", rateSatang: 60000 };
  const cut = line({ label: "ตัด", serviceId: "c", amountSatang: 13500 });
  const r = swapService([line({ shares: splitEqually(48000, ["a", "b"]) }), cut], "m", next);
  assert.equal(r.blocked, false);
  assert.deepEqual(r.lines.map(l => l.amountSatang), [60000, 13500]);
  assert.deepEqual(r.lines[0].shares.map(s => s.amountSatang), [30000, 30000]);
  assert.equal(swapService([line({ basis: "MANUAL", amountSatang: 50000 })], "m", next).blocked, true);
  assert.equal(swapService([line({ basis: "MANUAL" })], "m", next, true).lines[0].amountSatang, 60000);
  assert.deepEqual(swapService([line(), cut], "m", { serviceId: "w", label: "สระ", rateSatang: 0 }).lines, [cut]);
});
test("the editor's lines are checked", () => {
  const ok = { label: "สี", amountSatang: 48000, shares: [{ staffId: "a", amountSatang: 24000 }, { staffId: "b", amountSatang: 24000 }] };
  assert.equal(parseCommissionLines([ok]).length, 1);
  assert.throws(() => parseCommissionLines([{ ...ok, amountSatang: 50000 }]), /ไม่ตรง/);
  assert.throws(() => parseCommissionLines([{ ...ok, amountSatang: -1 }]));
  assert.throws(() => parseCommissionLines([{ ...ok, shares: [ok.shares[0], ok.shares[0]] }]));
  assert.throws(() => parseCommissionLines([{ ...ok, label: " " }]));
  assert.throws(() => parseCommissionLines("x"));
});
