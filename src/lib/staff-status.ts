/** Pure rules for the staff pages (no database — safe in client components). */

export type TodayStatus = "WORKING" | "NOT_IN" | "UPCOMING" | "DONE" | "OFF";

export const STATUS_META: Record<TodayStatus, { label: string; bg: string; fg: string; dot: string; order: number }> = {
  WORKING:  { label: "กำลังทำงาน",      bg: "#E9F6EE", fg: "#166534", dot: "#22A35A", order: 0 },
  NOT_IN:   { label: "ยังไม่สแกนเข้า",    bg: "#FDECEA", fg: "#B42318", dot: "#D92D20", order: 1 },
  UPCOMING: { label: "รอเข้ากะ",   bg: "#FEF6E7", fg: "#8A5A00", dot: "#E0A100", order: 2 },
  DONE:     { label: "เลิกงานแล้ว",      bg: "#EEF1F6", fg: "#3F4E68", dot: "#7A8AA8", order: 3 },
  OFF:      { label: "ไม่มีกะวันนี้",     bg: "#F4EEE9", fg: "#765D50", dot: "#C4B0A4", order: 4 },
};

/** Where someone stands right now, from today's shift(s) and scans. `now` is Bangkok "HH:mm". */
export function todayStatus(
  slots: { shift: string | null; clockIn: string | null; clockOut: string | null }[],
  now: string,
): TodayStatus {
  if (slots.some(s => s.clockIn && !s.clockOut)) return "WORKING";
  const waiting = slots.filter(s => s.shift && !s.clockIn);
  const started = waiting.filter(s => s.shift!.split("–")[0] <= now);
  if (started.length) return "NOT_IN";
  if (waiting.length) return "UPCOMING";
  return slots.some(s => s.clockOut) ? "DONE" : "OFF";
}

/**
 * Dates without a shift, from `from` to the person's last planned shift. Days
 * after that are not planned yet, so they are not reported as days off.
 */
export function daysWithoutShift(shiftDays: string[], from: string): string[] {
  const have = new Set(shiftDays);
  const last = [...have].sort().at(-1);
  const out: string[] = [];
  for (let d = from; last && d < last; d = nextDay(d)) if (!have.has(d)) out.push(d);
  return out;
}

/** Weekdays Monday first; the number is JavaScript's (0 = Sunday). */
export const WEEKDAYS = [[1, "จันทร์"], [2, "อังคาร"], [3, "พุธ"], [4, "พฤหัส"], [5, "ศุกร์"], [6, "เสาร์"], [0, "อาทิตย์"]] as const;

/** "ทุกวันพุธ", "ทุกวันพุธ และศุกร์"; null when not set. */
export function weeklyOffText(days: number[]): string | null {
  const names = WEEKDAYS.filter(([n]) => days.includes(n)).map(([, label]) => label);
  return names.length ? `ทุกวัน${names.join(" และ")}` : null;
}

export const nextDay = (ymd: string) => new Date(Date.parse(ymd + "T12:00:00Z") + 86400000).toISOString().slice(0, 10);
