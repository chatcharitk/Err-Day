/** Is someone free? One rule for finding a time and for booking it: the planning board. */
import { prisma } from "@/lib/prisma";
import { branchHoursOn } from "@/lib/branch-hours";
import { checkCapacity, timeToMins } from "@/lib/capacity";
import { bangkokTodayStr } from "@/lib/payroll";
import { buildBoard, hits, type PlanDay } from "@/lib/plan-board";
import { loadPlanDays } from "@/lib/plan-load";
import { ToolError, type BranchRow } from "./lookup";
import { range } from "./tool";

/** A branch's day as the planning board has it, plus stylists helping on someone else's booking. */
export async function loadDay(branchId: string, date: string): Promise<PlanDay> {
  const [[day], helpers] = await Promise.all([
    loadPlanDays(branchId, [date]),
    prisma.bookingStaff.findMany({ where: { booking: { branchId, date: range(date, date) } }, select: { bookingId: true, staffId: true, staff: { select: { name: true } } } }),
  ]);
  const also = helpers.flatMap(h => {
    const b = day.bookings.find(x => x.id === h.bookingId);
    return b && b.staffId !== h.staffId ? [{ ...b, staffId: h.staffId, staffName: h.staff.name }] : [];
  });
  return { ...day, bookings: [...day.bookings, ...also] };
}

/** Why this booking does not fit the day, or null when it does. */
function problem(day: PlanDay, a: number, z: number, staffId: string | null): string | null {
  if (staffId) {
    const me = day.staff.find(s => s.id === staffId);
    if (!me?.shifts.some(s => s.a <= a && s.z >= z)) return "ช่างคนนี้ไม่ได้เข้างานช่วงนั้น";
    if (day.bookings.some(b => b.staffId === staffId && hits(a, z, b))) return "ช่างคนนี้ไม่ว่างช่วงนั้น";
    if (day.blocks.some(b => (!b.staffId || b.staffId === staffId) && hits(a, z, b))) return "ช่างคนนี้ถูกปิดคิวช่วงนั้น";
  }
  const before = buildBoard(day);
  const free = before.lanes.filter(l => l.shifts.some(s => s.a <= a && s.z >= z) && ![...l.bookings, ...l.blocks].some(x => hits(a, z, x)));
  if (free.length > before.over.filter(b => hits(a, z, b)).length && (!staffId || free.some(l => l.id === staffId))) return null;
  // Bookings without a stylist can still be shuffled: fine when nobody ends up left over.
  const extra = { id: "new", a, z, staffId, staffName: null, customer: "", service: "" };
  if (buildBoard({ ...day, bookings: [...day.bookings, extra] }).over.length <= before.over.length) return null;
  return "ช่วงนั้นคิวเต็ม ไม่มีช่างว่าง";
}

/** Refuses with the reason unless a stylist is free then, or the owner chose to squeeze it in. */
export async function mustFit(branch: BranchRow, date: string, startTime: string, endTime: string, staffId: string | null, overbook: boolean | undefined, excludeBookingId?: string) {
  if (date < bangkokTodayStr()) throw new ToolError("เป็นวันที่ผ่านไปแล้ว ลงคิวย้อนหลังผ่าน AI ไม่ได้");
  if (timeToMins(endTime) <= timeToMins(startTime)) throw new ToolError("คิวนี้เลยเที่ยงคืน เลือกเวลาเร็วขึ้น");
  if (overbook) return;
  const { open, close } = branchHoursOn(branch, date);
  if (startTime < open || endTime > close) throw new ToolError(`นอกเวลาเปิดร้าน (${open}–${close}) — ถ้าเจ้าของยืนยันว่าจะลง ให้ส่ง allow_overbook`);
  const day = await loadDay(branch.id, date);
  let why: string | null;
  if (day.staff.length) {
    why = problem({ ...day, bookings: day.bookings.filter(b => b.id !== excludeBookingId) }, timeToMins(startTime), timeToMins(endTime), staffId);
  } else { // no roster yet: only the general limit can be checked
    const c = await checkCapacity({ branchId: branch.id, date, startTime, endTime, staffId, excludeBookingId });
    why = c.ok ? null : c.reason === "selected_staff_busy" ? "ช่างคนนี้ไม่ว่างช่วงนั้น" : "ช่วงนั้นคิวเต็ม";
  }
  if (why) throw new ToolError(`${why} — ใช้ find_free_slots หาเวลาอื่น หรือถ้าเจ้าของยืนยันว่าจะลงแทรก ให้ส่ง allow_overbook`);
}

let turn: Promise<unknown> = Promise.resolve();
/**
 * Check and save without anyone slipping in between: the same per-branch-day
 * lock online bookings take. One at a time in this process, because each holds
 * a database connection while the handler inside uses another.
 */
export function holdDay<T>(branchId: string, date: string, fn: () => Promise<T>): Promise<T> {
  const mine = turn.then(() => prisma.$transaction(async tx => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`booking:${branchId}:${date}`})::int8)`;
    return fn();
  }, { maxWait: 10_000, timeout: 25_000 }));
  turn = mine.catch(() => {});
  return mine;
}
