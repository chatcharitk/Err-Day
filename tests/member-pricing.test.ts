import test from "node:test";
import assert from "node:assert/strict";
import { memberPriceApplies, MEMBER_EXCEPT_WASH_SKU, readMemberPricing } from "../src/lib/member-scope";
import { resolveServicePrice } from "../src/lib/promotions";

process.env.DATABASE_URL ??= "postgresql://x:x@127.0.0.1:1/x"; // never connected: only the pure rule is used
const rule = async () => (await import("../src/lib/member-pricing")).memberPricingOnDate;

const pkg = (packageSku: string, extra = {}) => ({
  packageSku, startedAt: new Date("2027-01-02T12:00:00Z"), expiresAt: new Date("2027-04-01T23:59:59.999+07:00"),
  closedAt: null, pendingActivation: false, usageLimit: 0, usagesUsed: 0, ...extra,
});

test("the except-wash package runs its 90 days and gives way to a full one", async () => {
  const on = await rule();
  const own = [pkg(MEMBER_EXCEPT_WASH_SKU)];
  for (const [day, want] of [["2027-01-01", false], ["2027-01-02", "except-wash"], ["2027-04-01", "except-wash"], ["2027-04-02", false]] as const) {
    assert.equal(on(null, own, day, "2027-01-02"), want, day);
  }
  assert.equal(on(null, [...own, pkg("svc-pkg5", { usageLimit: 5, usagesUsed: 1 })], "2027-02-01", "2027-01-02"), true);
  const member = { activatedAt: new Date("2027-01-10T12:00:00Z"), expiresAt: new Date("2027-02-08T12:00:00Z"), pendingActivation: false, usagesAllowed: 0, usagesUsed: 0, cycles: [] };
  assert.equal(on(member, own, "2027-01-20", "2027-01-20"), true);
  assert.equal(on(member, own, "2027-02-20", "2027-02-20"), "except-wash");
});

test("except-wash: member price on everything but the wash", () => {
  const price = (serviceId: string, isMember: boolean | "except-wash") =>
    resolveServicePrice({ serviceId, appointmentDate: "2027-02-10", listPrice: 38000, memberPrice: 10000, isMember });
  assert.deepEqual(["svc-walkin", "svc-ordeve-root"].map(id => price(id, "except-wash")), [38000, 10000]);
  assert.deepEqual(["svc-walkin", "svc-ordeve-root"].map(id => price(id, true)), [10000, 10000]);
  assert.deepEqual(["svc-walkin", "svc-ordeve-root"].map(id => price(id, false)), [38000, 38000]);
  assert.equal(memberPriceApplies("except-wash", "svc-walkin"), false);
  assert.deepEqual([true, "except-wash", "yes", null, 1].map(readMemberPricing), [true, "except-wash", false, false, false]);
});
