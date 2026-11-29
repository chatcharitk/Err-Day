/** Pure money/time rules, shared by the preview and server. Money is integer satang. */
export function validDay(value: string): boolean {
  return (
    /^\d{4}-\d{2}-\d{2}$/.test(value) &&
    Number.isFinite(Date.parse(value)) &&
    new Date(value).toISOString().slice(0, 10) === value
  );
}
export function numberIn(
  value: unknown,
  label: string,
  min = 0,
  max = 2_000_000_000,
  integer = true,
): number {
  if (
    typeof value !== "number" ||
    !Number.isFinite(value) ||
    value < min ||
    value > max ||
    (integer && !Number.isSafeInteger(value))
  )
    throw new Error(`${label} ไม่ถูกต้อง`);
  return value;
}
export type ExpenseLine = {
  description: string;
  quantity: number;
  unitPrice: number;
  totalPrice?: number;
  kind?: string | null;
};
export type VatMode = "NONE" | "INCLUSIVE" | "EXCLUSIVE" | "LEGACY";
export function expenseTotals(input: {
  items: ExpenseLine[];
  totalAmount?: number;
  discountAmount?: number;
  vatMode: VatMode;
  vatRate?: number;
  vatAmount?: number | null;
  withholdingAmount?: number;
}) {
  const items = input.items.map((it) => {
    if (typeof it.description !== "string" || !it.description.trim())
      throw new Error("กรุณาระบุชื่อรายการ");
    const quantity = numberIn(it.quantity, "จำนวน", 0.001, 1_000_000, false);
    const unitPrice = numberIn(it.unitPrice, "ราคาต่อหน่วย");
    const totalPrice =
      input.vatMode === "LEGACY" && it.totalPrice !== undefined
        ? numberIn(it.totalPrice, "ยอดรายการเดิม")
        : Math.round(quantity * unitPrice);
    numberIn(totalPrice, "ยอดรายการ");
    return {
      description: it.description.trim(),
      quantity,
      unitPrice,
      totalPrice,
      ...(it.kind ? { kind: it.kind } : {}),
    };
  });
  const subtotal = items.length
    ? items.reduce((s, it) => s + it.totalPrice, 0)
    : numberIn(input.totalAmount, "ยอดเงิน");
  numberIn(subtotal, "ยอดรวม");
  const discount = numberIn(input.discountAmount ?? 0, "ส่วนลด", 0, subtotal);
  const taxable = subtotal - discount;
  const rate = numberIn(input.vatRate ?? 7, "อัตรา VAT", 0, 100, false);
  let vat = 0;
  let total = taxable;
  if (input.vatMode === "EXCLUSIVE") {
    vat = Math.round((taxable * rate) / 100);
    total += vat;
  } else if (input.vatMode === "INCLUSIVE")
    vat = Math.round((taxable * rate) / (100 + rate));
  else if (input.vatMode === "LEGACY") {
    total = numberIn(input.totalAmount, "ยอดเดิม");
    vat = numberIn(input.vatAmount ?? 0, "VAT เดิม", 0, total);
  } else if (input.vatMode !== "NONE")
    throw new Error("วิธีคิด VAT ไม่ถูกต้อง");
  numberIn(total, "ยอดรวม");
  const withholding = numberIn(
    input.withholdingAmount ?? 0,
    "ภาษีหัก ณ ที่จ่าย",
    0,
    total,
  );
  return {
    items,
    subtotal,
    vatAmount: vat,
    totalAmount: total,
    netAmount: total - withholding,
    discountAmount: discount,
    withholdingAmount: withholding,
  };
}
export function workMinutes(
  clockIn: string | Date,
  clockOut: string | Date,
  breakMinutes = 0,
): number {
  const elapsed =
    (new Date(clockOut).getTime() - new Date(clockIn).getTime()) / 60000;
  numberIn(elapsed, "ช่วงเวลาเข้า–ออก (ไม่เกิน 24 ชม.)", 1, 1440);
  numberIn(breakMinutes, "เวลาพัก", 0, elapsed);
  return elapsed - breakMinutes;
}
export function overtimeMinutes(
  workedMinutes: number,
  normalMinutes: number,
): number {
  numberIn(workedMinutes, "เวลาทำงาน", 0, 1440);
  numberIn(normalMinutes, "ชั่วโมงปกติ", 1, 1440);
  return Math.max(0, workedMinutes - normalMinutes);
}
/** OT is paid in half-hour blocks, rounded up in the employee's favor — any
 *  OT at all (even one minute) rounds up to the next 0.5 hr. */
export function roundUpToHalfHour(hours: number): number {
  return Math.ceil(hours * 2) / 2;
}

// ── Counting clock times against the planned shift (owner's rule, 30 Nov 2026) ──
/** Leaving up to this many minutes after the shift ends counts as leaving on time. */
export const OT_GRACE_MINUTES = 15;
/** Staying longer adds time in blocks of this size, each with the same grace. */
export const OT_BLOCK_MINUTES = 30;

/** Minutes past the shift end that count, from minutes actually stayed:
 *  ≤15 → 0 · 16–45 → 30 · 46–75 → 60 · 76–105 → 90 … */
export function countedOverMinutes(overMinutes: number): number {
  if (overMinutes <= OT_GRACE_MINUTES) return 0;
  return Math.ceil((overMinutes - OT_GRACE_MINUTES) / OT_BLOCK_MINUTES) * OT_BLOCK_MINUTES;
}

export interface ShiftWindow {
  /** "10:00" — earliest planned start that day. */
  start: string;
  /** "21:00" — latest planned end that day. */
  end: string;
}

/** The day's planned window from its shift rows (earliest start → latest end), or null. */
export function shiftWindowOf(shifts: { startTime: string; endTime: string }[]): ShiftWindow | null {
  const ok = shifts.filter((s) => /^\d{2}:\d{2}$/.test(s.startTime) && /^\d{2}:\d{2}$/.test(s.endTime) && s.startTime < s.endTime);
  if (!ok.length) return null;
  return {
    start: ok.reduce((m, s) => (s.startTime < m ? s.startTime : m), ok[0].startTime),
    end: ok.reduce((m, s) => (s.endTime > m ? s.endTime : m), ok[0].endTime),
  };
}

export interface CountedTimes {
  /** Times payroll counts (ISO). Equal to the actual times when there is no usable shift. */
  countedIn: string;
  countedOut: string;
  /** Counted minutes, after the break. */
  countedMinutes: number;
  /** "SHIFT" = counted against the shift; "ACTUAL" = no shift / times don't touch the shift. */
  basis: "SHIFT" | "ACTUAL";
  /** Came this many minutes before the shift start (not counted). */
  earlyMinutes: number;
  /** Came this many minutes after the shift start. */
  lateMinutes: number;
  /** Left this many minutes after the shift end (actual). */
  overMinutes: number;
  /** …of which this many count (countedOverMinutes). */
  overCountedMinutes: number;
  /** Left this many minutes before the shift end. */
  leftEarlyMinutes: number;
}

/**
 * Actual clock-in/out → the times payroll counts, measured against the planned shift:
 *  - came before the shift → counted from the shift start;
 *  - came late / left early → the actual time;
 *  - left within 15 min after the shift end → counted to the shift end;
 *  - stayed longer → shift end + countedOverMinutes (30-min blocks, 15-min grace each).
 * No shift that day, or times that don't overlap the shift at all → the actual times.
 * `ymd` is the Bangkok calendar day of the shift.
 */
export function countedTimes(
  ymd: string,
  clockIn: string | Date,
  clockOut: string | Date,
  breakMinutes: number,
  shift: ShiftWindow | null,
): CountedTimes {
  const inMs = new Date(clockIn).getTime(), outMs = new Date(clockOut).getTime();
  const actual = (): CountedTimes => ({
    countedIn: new Date(inMs).toISOString(), countedOut: new Date(outMs).toISOString(),
    countedMinutes: Math.max(0, Math.round((outMs - inMs) / 60000) - breakMinutes),
    basis: "ACTUAL", earlyMinutes: 0, lateMinutes: 0, overMinutes: 0, overCountedMinutes: 0, leftEarlyMinutes: 0,
  });
  if (!shift) return actual();
  const startMs = Date.parse(`${ymd}T${shift.start}:00+07:00`);
  const endMs = Date.parse(`${ymd}T${shift.end}:00+07:00`);
  if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs <= startMs) return actual();
  if (outMs <= startMs || inMs >= endMs) return actual(); // worked entirely outside the shift
  const min = (ms: number) => Math.round(ms / 60000);
  const over = Math.max(0, min(outMs - endMs));
  const overCounted = countedOverMinutes(over);
  const cIn = Math.max(inMs, startMs);
  const cOut = outMs <= endMs ? outMs : endMs + overCounted * 60000;
  return {
    countedIn: new Date(cIn).toISOString(),
    countedOut: new Date(cOut).toISOString(),
    countedMinutes: Math.max(0, min(cOut - cIn) - breakMinutes),
    basis: "SHIFT",
    earlyMinutes: Math.max(0, min(startMs - inMs)),
    lateMinutes: Math.max(0, min(inMs - startMs)),
    overMinutes: over,
    overCountedMinutes: overCounted,
    leftEarlyMinutes: Math.max(0, min(endMs - outMs)),
  };
}

/** AUTO OT hours from counted minutes: anything beyond the normal day, in 0.5-hr steps (rounded up). */
export function autoOtHours(countedMinutes: number, normalMinutes: number): number {
  return roundUpToHalfHour(overtimeMinutes(countedMinutes, normalMinutes) / 60);
}
export function csvText(rows: unknown[][]): string {
  return (
    "\uFEFF" +
    rows
      .map((row) =>
        row
          .map((value) => {
            let s = value == null ? "" : String(value);
            // Spreadsheet formula injection, including leading whitespace.
            if (/^[\s]*[=+\-@]/.test(s)) s = "'" + s;
            return '"' + s.replaceAll('"', '""') + '"';
          })
          .join(","),
      )
      .join("\r\n")
  );
}
