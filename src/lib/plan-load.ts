import { prisma } from "@/lib/prisma";
import { branchHoursOn, dowOfYmd } from "@/lib/branch-hours";
import { addMinutes, evaluateCapacity, SALE_ONLY_SKUS, timeToMins, type DaySnapshot } from "@/lib/capacity";
import { customerLabel } from "@/lib/customer-name";
import { onlineStartTimes } from "@/lib/slots";
import { PLAN_DURATIONS, PLAN_PEOPLE, type PlanDay } from "@/lib/plan-board";

const ymd = (d: Date) => d.toISOString().slice(0, 10);

/** Several days of one branch for the planning board, in one round of queries.
 *  Online start times come from evaluateCapacity, the rule customers get. */
export async function loadPlanDays(branchId: string, dates: string[]): Promise<PlanDay[]> {
  // Bookings and shifts are stored at noon of the Bangkok day.
  const range = { gte: new Date(`${dates[0]}T00:00:00Z`), lte: new Date(`${dates[dates.length - 1]}T23:59:59.999Z`) };
  const [branch, staff, bookings, blocks, overrides] = await Promise.all([
    prisma.branch.findUnique({
      where: { id: branchId },
      select: { openTime: true, closeTime: true, onlineCap: true, bookingEnabled: true },
    }),
    prisma.staff.findMany({
      where: { branchId, isActive: true },
      orderBy: { name: "asc" },
      select: {
        id: true, name: true,
        shifts: { where: { date: range }, orderBy: { startTime: "asc" }, select: { date: true, startTime: true, endTime: true } },
      },
    }),
    prisma.booking.findMany({
      where: { branchId, date: range, status: { not: "CANCELLED" }, serviceId: { notIn: SALE_ONLY_SKUS } },
      orderBy: [{ startTime: "asc" }, { id: "asc" }],
      select: {
        id: true, date: true, startTime: true, endTime: true, staffId: true,
        staff: { select: { name: true } },
        customer: { select: { name: true, nickname: true } },
        service: { select: { nameTh: true } },
      },
    }),
    prisma.blockedSlot.findMany({
      where: { branchId, date: { in: dates } },
      select: { id: true, date: true, staffId: true, startTime: true, endTime: true, reason: true },
    }),
    prisma.capacityOverride.findMany({
      where: { branchId, OR: [{ date: range }, { dayOfWeek: { not: null } }] },
      select: { date: true, dayOfWeek: true, startTime: true, endTime: true, capacity: true },
    }),
  ]);

  /** How many customers could book this start online, one after another. */
  const onlineSeats = (snapshot: DaySnapshot, startTime: string, duration: number) => {
    const endTime = addMinutes(startTime, duration);
    const taken = [...snapshot.bookings];
    let n = 0;
    while (n < PLAN_PEOPLE.length && evaluateCapacity({ ...snapshot, bookings: taken }, startTime, endTime, null, true).ok) {
      taken.push({ id: `seat-${n++}`, startTime, endTime, staffId: null });
    }
    return n;
  };

  return dates.map((date) => {
    const { open, close } = branchHoursOn({ id: branchId, ...branch }, date);
    const dow = dowOfYmd(date);
    const dayStaff = staff.map((s) => ({ ...s, shifts: s.shifts.filter((x) => ymd(x.date) === date) }));
    const dayBookings = bookings.filter((b) => ymd(b.date) === date);
    const dayBlocks = blocks.filter((b) => b.date === date);
    const snapshot: DaySnapshot = {
      branchId,
      onlineCap: branch?.onlineCap ?? null,
      overrides: overrides
        .filter((o) => (o.date ? ymd(o.date) === date : false) || o.dayOfWeek === dow)
        .map((o) => ({ startTime: o.startTime, endTime: o.endTime, capacity: o.capacity, specific: o.date != null })),
      activeStaffIds: staff.map((s) => s.id),
      hasShifts: dayStaff.some((s) => s.shifts.length > 0),
      shifts: dayStaff.flatMap((s) => s.shifts.map((x) => ({ staffId: s.id, startTime: x.startTime, endTime: x.endTime }))),
      bookings: dayBookings,
      blockedSlots: dayBlocks,
    };
    const starts = branch?.bookingEnabled === false ? [] : onlineStartTimes(open, close);
    const span = (x: { startTime: string; endTime: string }) => {
      const a = timeToMins(x.startTime), z = timeToMins(x.endTime);
      return { a, z: z > a ? z : Math.max(a + 15, timeToMins(close)) }; // an end past midnight reads as "until closing"
    };
    return {
      date, open: timeToMins(open), close: timeToMins(close),
      staff: dayStaff.filter((s) => s.shifts.length).map((s) => ({ id: s.id, name: s.name, shifts: s.shifts.map(span) })),
      bookings: dayBookings.map((b) => ({
        id: b.id, ...span(b), staffId: b.staffId, staffName: b.staff?.name ?? null,
        customer: customerLabel(b.customer), service: b.service.nameTh,
      })),
      blocks: dayBlocks.map((b) => ({ id: b.id, ...span(b), staffId: b.staffId, reason: b.reason })),
      online: Object.fromEntries(PLAN_DURATIONS.map((d) => [
        d, Object.fromEntries(starts.map((s) => [timeToMins(s), onlineSeats(snapshot, s, d)]).filter(([, n]) => n > 0)),
      ])),
    };
  });
}
