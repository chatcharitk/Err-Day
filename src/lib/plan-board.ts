/**
 * Planning board (/admin/m/plan) — which times are free, per stylist.
 * Pure and client-safe (no Prisma), so changing the service length recounts
 * instantly on the phone.
 *
 * Most upcoming bookings have no stylist yet. Drawing only assigned ones would
 * make the day look emptier than it is, so each unassigned booking is placed
 * provisionally in a stylist's free time; what cannot be placed is `over`.
 */

/** Minutes since midnight. */
export interface Span { a: number; z: number }

export interface PlanBooking extends Span {
  id: string;
  staffId: string | null;
  staffName: string | null;
  customer: string;
  service: string;
}
export interface PlanBlock extends Span { id: string; staffId: string | null; reason: string | null }
export interface PlanStaff { id: string; name: string; shifts: Span[] }

export interface PlanDay {
  /** YYYY-MM-DD (Bangkok). */
  date: string;
  open: number;
  close: number;
  /** On shift that day. Empty = the roster is not filled in. */
  staff: PlanStaff[];
  bookings: PlanBooking[];
  blocks: PlanBlock[];
  /** Service length (minutes) → start time → how many customers can book that start
   *  online themselves, before the "today" lead-time cut-off (see onlineOpen). */
  online: Record<number, Record<number, number>>;
}

export interface Lane {
  id: string;
  name: string;
  shifts: Span[];
  bookings: PlanBooking[];
  blocks: PlanBlock[];
}
export interface Board { lanes: Lane[]; over: PlanBooking[] }
export interface FreeStart { t: number; laneIds: string[]; count: number }

export type PlanView = "grid" | "hours" | "week";
export const PLAN_VIEWS: [PlanView, string][] = [["grid", "ตารางช่าง"], ["hours", "รายชั่วโมง"], ["week", "7 วัน"]];
export const PLAN_DURATIONS = [45, 60, 90, 180];
/** Customers arriving together, each needing their own stylist at the same time. */
export const PLAN_PEOPLE = [1, 2, 3, 4, 5];
export const PLAN_STEP = 15;
/** Same lead time as getTakenSlots in capacity.ts. */
export const ONLINE_LEAD_MINUTES = 30;

export const hhmm = (m: number) =>
  `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;

export const hits = (a: number, z: number, x: Span) => a < x.z && z > x.a;

const busy = (l: Lane, a: number, z: number) =>
  l.bookings.some((b) => hits(a, z, b)) || l.blocks.some((b) => hits(a, z, b));
const covers = (l: { shifts: Span[] }, a: number, z: number) => l.shifts.some((s) => s.a <= a && s.z >= z);

/** Tries several arrangements and keeps the one leaving fewest bookings over. */
export function buildBoard(day: PlanDay): Board {
  const base: Lane[] = day.staff.map((s) => ({
    id: s.id, name: s.name, shifts: s.shifts, bookings: [],
    blocks: day.blocks.filter((b) => b.staffId === null || b.staffId === s.id),
  }));
  for (const b of day.bookings) {
    if (!b.staffId) continue;
    let lane = base.find((l) => l.id === b.staffId);
    // Working without a shift that day: show the column, but never as free time.
    if (!lane) base.push(lane = { id: b.staffId, name: b.staffName ?? "ช่าง", shifts: [], bookings: [], blocks: [] });
    lane.bookings.push(b);
  }
  const waiting = day.bookings.filter((b) => !b.staffId).sort((x, y) => x.a - y.a || y.z - x.z);

  let seed = 7;
  const random = () => (seed = (seed * 7919 + 17) % 9973) / 9973; // fixed seed → same picture every time
  let best: Board | null = null;
  for (let attempt = 0; attempt < 80; attempt++) {
    const lanes = base.map((l) => ({ ...l, bookings: [...l.bookings] }));
    const over: PlanBooking[] = [];
    for (const b of waiting) {
      const fits = lanes.filter((l) => covers(l, b.a, b.z) && !busy(l, b.a, b.z));
      if (!fits.length) { over.push(b); continue; }
      const lastEnd = (l: Lane) => Math.max(0, ...l.bookings.filter((x) => x.z <= b.a).map((x) => x.z));
      const pick = attempt
        ? fits[Math.floor(random() * fits.length)]
        : fits.sort((p, q) => lastEnd(q) - lastEnd(p))[0]; // tightest gap first
      pick.bookings.push(b);
    }
    if (!best || over.length < best.over.length) best = { lanes, over };
    if (!best.over.length) break;
  }
  for (const l of best!.lanes) l.bookings.sort((x, y) => x.a - y.a || x.z - y.z);
  return best!;
}

/** First bookable minute of a day: past days none, today from now (next quarter), later days all. */
export function earliestStart(date: string, today: string, nowMin: number): number {
  if (date < today) return Infinity;
  return date === today ? Math.ceil(nowMin / PLAN_STEP) * PLAN_STEP : 0;
}

/** Every quarter-hour start where at least one stylist is free for `duration`.
 *  Bookings that fit no stylist still need one, so they are taken off the count. */
export function freeStarts(day: PlanDay, board: Board, duration: number, earliest = 0): FreeStart[] {
  const out: FreeStart[] = [];
  const first = Math.ceil(Math.max(day.open, earliest) / PLAN_STEP) * PLAN_STEP;
  for (let t = first; t + duration <= day.close; t += PLAN_STEP) {
    const free = board.lanes.filter((l) => covers(l, t, t + duration) && !busy(l, t, t + duration));
    const count = free.length - board.over.filter((b) => hits(t, t + duration, b)).length;
    if (count > 0) out.push({ t, laneIds: free.map((l) => l.id), count });
  }
  return out;
}

/** Can `people` customers book this start online themselves right now? */
export function onlineOpen(day: PlanDay, duration: number, t: number, today: string, nowMin: number, people = 1): boolean {
  if (day.date < today) return false;
  if (day.date === today && t < nowMin + ONLINE_LEAD_MINUTES) return false;
  return (day.online[duration]?.[t] ?? 0) >= people;
}

/** Share of the remaining staffed time still free, 0–100; null = no shifts left to count. */
export function freeShare(day: PlanDay, board: Board, earliest: number): number | null {
  let all = 0, free = 0;
  for (const l of board.lanes) for (const s of l.shifts) {
    const from = Math.ceil(Math.max(s.a, day.open, earliest) / PLAN_STEP) * PLAN_STEP;
    for (let t = from; t + PLAN_STEP <= Math.min(s.z, day.close); t += PLAN_STEP) {
      all++;
      if (!busy(l, t, t + PLAN_STEP)) free++;
    }
  }
  return all ? Math.round((free / all) * 100) : null;
}

/** Side-by-side columns for bookings that overlap within one stylist's lane. */
export function sideBySide<T extends Span>(items: T[]): { item: T; col: number; cols: number }[] {
  const out: { item: T; col: number; cols: number }[] = [];
  let group: { item: T; col: number; cols: number }[] = [], end = -1;
  const flush = () => { const n = Math.max(0, ...group.map((g) => g.col + 1)); group.forEach((g) => (g.cols = n)); out.push(...group); group = []; };
  for (const item of [...items].sort((x, y) => x.a - y.a || x.z - y.z)) {
    if (item.a >= end) flush();
    let col = 0;
    while (group.some((g) => g.col === col && hits(item.a, item.z, g.item))) col++;
    group.push({ item, col, cols: 1 });
    end = Math.max(end, item.z);
  }
  flush();
  return out;
}

/** The stretches a group can use: each start with its service time, touching ones joined. */
export function startWindows(starts: number[], duration: number): Span[] {
  const out: Span[] = [];
  for (const t of starts) {
    const last = out[out.length - 1];
    if (last && t <= last.z) last.z = Math.max(last.z, t + duration); else out.push({ a: t, z: t + duration });
  }
  return out;
}

/** Quarter-hour starts → "11:00–12:15, 15:00". */
export function rangesText(starts: number[]): string {
  const r: [number, number][] = [];
  for (const t of starts) {
    const l = r[r.length - 1];
    if (l && t - l[1] === PLAN_STEP) l[1] = t; else r.push([t, t]);
  }
  return r.map(([a, z]) => (a === z ? hhmm(a) : `${hhmm(a)}–${hhmm(z)}`)).join(", ");
}
