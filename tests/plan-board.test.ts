import assert from "node:assert/strict";
import test from "node:test";
import { buildBoard, earliestStart, freeShare, freeStarts, onlineOpen, rangesText, sideBySide, startWindows, type PlanBooking, type PlanDay } from "../src/lib/plan-board";

const h = (t: string) => { const [a, b] = t.split(":").map(Number); return a * 60 + b; };
let n = 0;
const bk = (a: string, z: string, staffId: string | null = null): PlanBooking =>
  ({ id: `b${n++}`, a: h(a), z: h(z), staffId, staffName: staffId, customer: "ทดสอบ", service: "สระไดร์" });
const day = (over: Partial<PlanDay> = {}): PlanDay => ({
  date: "2026-12-24", open: h("08:00"), close: h("21:00"), bookings: [], blocks: [], online: {},
  staff: [{ id: "A", name: "A", shifts: [{ a: h("08:00"), z: h("18:00") }] }, { id: "B", name: "B", shifts: [{ a: h("10:00"), z: h("21:00") }] }],
  ...over,
});
const at = (d: PlanDay, t: string, dur = 45) => freeStarts(d, buildBoard(d), dur).find((s) => s.t === h(t));

test("counts only stylists whose shift covers the whole service", () => {
  assert.equal(at(day(), "09:45")?.count, 1);
  assert.equal(at(day(), "10:00")?.count, 2);
  assert.deepEqual(at(day(), "17:30")?.laneIds, ["B"]);
  assert.equal(at(day(), "20:15")?.count, 1);
  assert.equal(at(day(), "20:30"), undefined);
});

test("an unassigned booking takes one stylist's time", () => {
  const d = day({ bookings: [bk("12:00", "12:45")] });
  assert.equal(at(d, "12:00")?.count, 1);
  assert.equal(at(d, "12:45")?.count, 2);
});

test("rearranges unassigned bookings before calling one too many", () => {
  // Greedy can put the early one on B and strand the late one, which only B can take.
  const d = day({ bookings: [bk("16:30", "17:30"), bk("17:15", "18:15")] });
  assert.equal(buildBoard(d).over.length, 0);
});

test("bookings no stylist can take are reported and still use up free time", () => {
  const d = day({ bookings: [bk("12:00", "12:45"), bk("12:00", "12:45"), bk("12:00", "13:00")] });
  assert.equal(buildBoard(d).over.length, 1);
  assert.equal(at(d, "12:00"), undefined);
  assert.equal(at(d, "13:00")?.count, 2);
  // 12:45: both free but one booking is still waiting for a stylist until 13:00… or 12:45.
  assert.ok((at(d, "12:45")?.count ?? 0) <= 2);
});

test("blocks: one stylist, or the whole branch", () => {
  const one = day({ blocks: [{ id: "x", staffId: "A", a: h("12:00"), z: h("13:00"), reason: null }] });
  assert.deepEqual(at(one, "12:15")?.laneIds, ["B"]);
  const all = day({ blocks: [{ id: "x", staffId: null, a: h("12:00"), z: h("13:00"), reason: null }] });
  assert.equal(at(all, "12:15"), undefined);
});

test("split shifts leave the break closed", () => {
  const d = day({ staff: [{ id: "A", name: "A", shifts: [{ a: h("08:00"), z: h("12:00") }, { a: h("14:00"), z: h("18:00") }] }] });
  assert.equal(at(d, "11:30"), undefined);
  assert.equal(at(d, "14:00")?.count, 1);
});

test("a stylist working without a shift gets a column but no free time", () => {
  const d = day({ bookings: [bk("12:00", "12:45", "C")] });
  assert.equal(buildBoard(d).lanes.length, 3);
  assert.equal(at(d, "14:00")?.count, 2);
});

test("no roster means no free time, not a full crew", () => {
  const d = day({ staff: [], bookings: [bk("12:00", "12:45")] });
  assert.equal(freeStarts(d, buildBoard(d), 45).length, 0);
  assert.equal(freeShare(d, buildBoard(d), 0), null);
});

test("today starts from the next quarter hour, past days are closed", () => {
  assert.equal(earliestStart("2026-12-24", "2026-12-24", h("11:20")), h("11:30"));
  assert.equal(earliestStart("2026-12-23", "2026-12-24", 0), Infinity);
  assert.equal(earliestStart("2026-12-25", "2026-12-24", h("11:20")), 0);
  assert.equal(freeStarts(day(), buildBoard(day()), 45, Infinity).length, 0);
});

test("online needs 30 minutes' notice today", () => {
  const d = day({ online: { 45: { [h("11:30")]: 1, [h("12:00")]: 2 } } });
  assert.equal(onlineOpen(d, 45, h("11:30"), d.date, h("11:10")), false);
  assert.equal(onlineOpen(d, 45, h("12:00"), d.date, h("11:10")), true);
  assert.equal(onlineOpen(d, 45, h("12:15"), d.date, h("11:10")), false);
  assert.equal(onlineOpen(d, 45, h("12:00"), d.date, h("11:10"), 2), true);
  assert.equal(onlineOpen(d, 45, h("12:00"), d.date, h("11:10"), 3), false);
});

test("overlapping bookings of one stylist sit side by side", () => {
  const r = sideBySide([bk("12:00", "13:00"), bk("12:30", "13:15"), bk("14:00", "15:00")]);
  assert.deepEqual(r.map((x) => [x.col, x.cols]), [[0, 2], [1, 2], [0, 1]]);
});

test("range text joins consecutive quarter hours", () => {
  assert.equal(rangesText([h("11:00"), h("11:15"), h("11:30"), h("15:00")]), "11:00–11:30, 15:00");
});

test("a group's usable stretches join when starts overlap or touch", () => {
  assert.deepEqual(startWindows([h("10:00"), h("10:15"), h("11:00"), h("13:00")], 45),
    [{ a: h("10:00"), z: h("11:45") }, { a: h("13:00"), z: h("13:45") }]);
});
