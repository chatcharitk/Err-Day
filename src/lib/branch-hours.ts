/**
 * Opening hours per branch and day of week — the single place that knows
 * which branches keep different hours on some days. Branch.openTime /
 * closeTime (admin → settings) are the normal hours; the exceptions below
 * override them on specific days. Client-safe (no Prisma).
 */

type DayHours = { open?: string; close?: string };

/** Day-of-week exceptions (0 = Sunday … 6 = Saturday). */
const DAY_EXCEPTIONS: Record<string, Partial<Record<number, DayHours>>> = {
  // สุขุมวิท: Sunday opens at 10:00.
  "branch-sukhumvit":    { 0: { open: "10:00" } },
  // บางนา: same hours every day (07:00–21:00 from settings).
  // เซ็นทรัลเวิลด์: Mon–Fri 08:00–21:00, Sat–Sun 08:00–18:00.
  "branch-centralworld": { 0: { close: "18:00" }, 6: { close: "18:00" } },
};

export interface BranchHoursInput {
  id:        string;
  openTime?: string | null;
  closeTime?: string | null;
}

/** Day of week for a Bangkok calendar day "YYYY-MM-DD". */
export function dowOfYmd(ymd: string): number {
  return new Date(`${ymd}T12:00:00Z`).getUTCDay();
}

/** { open, close } ("HH:mm") for this branch on that day of week. */
export function branchHours(branch: BranchHoursInput, dow: number): { open: string; close: string } {
  const ex = DAY_EXCEPTIONS[branch.id]?.[dow];
  return {
    open:  ex?.open  ?? branch.openTime  ?? "08:00",
    close: ex?.close ?? branch.closeTime ?? "21:00",
  };
}

/** Same, for a Bangkok calendar day "YYYY-MM-DD". */
export function branchHoursOn(branch: BranchHoursInput, ymd: string) {
  return branchHours(branch, dowOfYmd(ymd));
}

const DAY_TH = ["อา.", "จ.", "อ.", "พ.", "พฤ.", "ศ.", "ส."];

/** Thai one-liner of the week's hours, e.g. "จ.–ศ. 08:00–21:00, ส.–อา. 08:00–18:00". */
export function branchHoursTextTh(branch: BranchHoursInput): string {
  // Monday-first, grouping consecutive days with identical hours.
  const order = [1, 2, 3, 4, 5, 6, 0];
  const groups: { days: number[]; text: string }[] = [];
  for (const d of order) {
    const h = branchHours(branch, d);
    const text = `${h.open}–${h.close}`;
    const last = groups[groups.length - 1];
    if (last && last.text === text) last.days.push(d);
    else groups.push({ days: [d], text });
  }
  if (groups.length === 1) return `ทุกวัน ${groups[0].text}`;
  return groups
    .map(g => `${DAY_TH[g.days[0]]}${g.days.length > 1 ? `–${DAY_TH[g.days[g.days.length - 1]]}` : ""} ${g.text}`)
    .join(", ");
}
