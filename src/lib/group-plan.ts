import { addMinutes, evaluateCapacity, timeToMins, type DaySnapshot } from "@/lib/capacity";
import { bookedUntil, COLOUR_LAST_START, SLOT_STEP } from "@/lib/slots";

/**
 * Times for a group: the first person starts at the chosen time, the others at
 * the same time or up to MAX_STAGGER minutes later, so a branch with two wash
 * beds can still take three people together. Each person is checked with the
 * ordinary online rules against the day plus the people already placed.
 */
export const MAX_STAGGER = 30;
export const MAX_GROUP = 4;
/** Offsets tried for everyone after the first. (Spelled out as a list: the production
 *  build drops an imported constant used in `+=`.) */
const LATER = Array.from({ length: MAX_STAGGER / SLOT_STEP + 1 }, (_, i) => i * SLOT_STEP);

export interface PlanPerson { duration: number; colour: boolean }

/** When this person is done (hair colour: by closing at the latest). */
export const personEnd = (from: string, p: PlanPerson, close: string) => bookedUntil(addMinutes(from, p.duration), close, p.colour);

/** Largest group a branch takes: never more than its own online limit. */
export const maxGroupSize = (onlineCap: number | null) => Math.min(MAX_GROUP, onlineCap ?? MAX_GROUP);

/** Start time per person (in the given order), or null when the group doesn't fit. */
export function planGroup(snapshot: DaySnapshot, start: string, people: PlanPerson[], close: string): string[] | null {
  const listed = people.map((_, i) => i);
  // The order typed first; otherwise whoever takes longest starts first.
  const longestFirst = [...listed].sort((a, b) => people[b].duration - people[a].duration);
  for (const order of [listed, longestFirst]) {
    const starts: string[] = [];
    let bookings = snapshot.bookings;
    const fits = order.every((who, k) => {
      const { duration, colour } = people[who];
      for (const late of k === 0 ? [0] : LATER) {
        // Hair colour may start until two hours before closing; the rest must finish by closing.
        if (timeToMins(start) + late + (colour ? COLOUR_LAST_START : duration) > timeToMins(close)) return false;
        const from = addMinutes(start, late), to = personEnd(from, people[who], close);
        if (!evaluateCapacity({ ...snapshot, bookings }, from, to, null, true).ok) continue;
        starts[who] = from;
        bookings = [...bookings, { id: `new-${who}`, startTime: from, endTime: to, staffId: null }];
        return true;
      }
      return false;
    });
    if (fits) return starts;
  }
  return null;
}
