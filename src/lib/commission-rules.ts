/**
 * ค่าคอม rules (owner, 31 Dec 2026). Pure, shared by the tills and the server.
 *  - every service on the bill earns its own rate; a bill can hold several
 *  - a line typed in by hand (ดัด ยืด ฟอก เกล้าผม…) earns 24% of its price
 *  - discounts never lower commission: amounts come from the price before them
 *  - one piece of work can be shared by 2–3 people, always adding up to the whole
 */
export const COMMISSION_PERCENT = 24;
export const MAX_SHARERS = 6;

export interface CommissionShareInput { staffId: string; amountSatang: number }
export interface CommissionLineInput {
  label: string;
  serviceId: string | null;
  addonId: string | null;
  priceSatang: number;
  quantity: number;
  amountSatang: number;
  basis: "RATE" | "PERCENT" | "MANUAL";
  /** Empty = all of it to the booking's own stylist. */
  shares: CommissionShareInput[];
}

/** 24% of a price, in whole baht. */
export const percentCommission = (priceSatang: number) =>
  Math.max(0, Math.round((priceSatang * COMMISSION_PERCENT) / 10_000) * 100);

/** Equal whole-baht shares; what doesn't divide goes to the first person. */
export function splitEqually(amountSatang: number, staffIds: string[]): CommissionShareInput[] {
  if (staffIds.length === 0) return [];
  const each = Math.floor(amountSatang / staffIds.length / 100) * 100;
  return staffIds.map((staffId, i) => ({ staffId, amountSatang: i === 0 ? amountSatang - each * (staffIds.length - 1) : each }));
}

/** The same people in the same proportions for a new amount. */
export function rescaleShares(shares: CommissionShareInput[], amountSatang: number): CommissionShareInput[] {
  const old = shares.reduce((v, s) => v + s.amountSatang, 0);
  const equal = Math.max(...shares.map(s => s.amountSatang)) - Math.min(...shares.map(s => s.amountSatang)) < 100 * shares.length;
  if (shares.length === 0) return [];
  if (old <= 0 || equal) return splitEqually(amountSatang, shares.map(s => s.staffId));
  const rest = shares.slice(1).map(s => ({ staffId: s.staffId, amountSatang: Math.round((s.amountSatang * amountSatang) / old / 100) * 100 }));
  const first = amountSatang - rest.reduce((v, s) => v + s.amountSatang, 0);
  return first < 0 ? splitEqually(amountSatang, shares.map(s => s.staffId)) : [{ staffId: shares[0].staffId, amountSatang: first }, ...rest];
}

export const totalOf = (lines: { amountSatang: number }[]) => lines.reduce((v, l) => v + l.amountSatang, 0);

/** What one row of a till's cart earns. Null = nothing (retail, packages, wash…). */
export function saleLine(i: {
  name: string; price: number; qty: number;
  serviceId?: string | null; addonId?: string | null;
  /** Configured commission per unit, satang. */
  rateSatang?: number;
  custom?: boolean;
  /** Bought today for a later visit: earned when the work is done. */
  prepaid?: boolean;
}): CommissionLineInput | null {
  if (i.prepaid || i.price < 0) return null;
  const price = i.price * i.qty;
  const amount = i.custom ? percentCommission(price) : (i.rateSatang ?? 0) * i.qty;
  if (amount <= 0) return null;
  return {
    label: i.name, serviceId: i.serviceId ?? null, addonId: i.addonId ?? null, priceSatang: price, quantity: i.qty,
    amountSatang: amount, basis: i.custom ? "PERCENT" : "RATE", shares: [],
  };
}

type PayLine = { label: string; amountSatang: number; shares: CommissionShareInput[] };

/** One person's part of a bill's lines, and the words payroll shows beside it. */
export function lineEarnings(lines: PayLine[], staffId: string, isPrimary: boolean): { amountSatang: number; parts: string[] } {
  const parts: string[] = [];
  let amountSatang = 0;
  for (const l of lines) {
    const mine = l.shares.length ? l.shares.find(s => s.staffId === staffId)?.amountSatang ?? 0 : isPrimary ? l.amountSatang : 0;
    if (mine <= 0) continue;
    amountSatang += mine;
    parts.push(`${l.label} ฿${(mine / 100).toLocaleString("th-TH")}${l.shares.length > 1 ? ` (แบ่ง ${l.shares.length} คน)` : ""}`);
  }
  return { amountSatang, parts };
}

/** Checks lines sent by the editor; throws a Thai message on a bad one. */
export function parseCommissionLines(input: unknown): Omit<CommissionLineInput, "basis">[] {
  if (!Array.isArray(input) || input.length > 30) throw new Error("รายการค่าคอมไม่ถูกต้อง");
  const money = (v: unknown) => {
    if (typeof v !== "number" || !Number.isInteger(v) || v < 0 || v > 10_000_000) throw new Error("ยอดค่าคอมไม่ถูกต้อง");
    return v;
  };
  return input.map((raw) => {
    const l = (raw ?? {}) as Record<string, unknown>;
    const label = typeof l.label === "string" ? l.label.trim().slice(0, 200) : "";
    if (!label) throw new Error("กรุณาใส่ชื่อรายการ");
    const amountSatang = money(l.amountSatang);
    const shares = (Array.isArray(l.shares) ? l.shares : []).map((s) => {
      const x = (s ?? {}) as Record<string, unknown>;
      if (typeof x.staffId !== "string" || !x.staffId) throw new Error("กรุณาเลือกช่าง");
      return { staffId: x.staffId, amountSatang: money(x.amountSatang) };
    });
    if (shares.length > MAX_SHARERS || new Set(shares.map(s => s.staffId)).size !== shares.length) throw new Error("รายชื่อช่างที่แบ่งไม่ถูกต้อง");
    if (shares.length && totalOf(shares) !== amountSatang) throw new Error(`"${label}" แบ่งแล้วยอดรวมไม่ตรงกับค่าคอม`);
    const quantity = l.quantity == null ? 1 : Number(l.quantity);
    if (!Number.isInteger(quantity) || quantity < 1 || quantity > 100) throw new Error("จำนวนไม่ถูกต้อง");
    return {
      label, amountSatang, shares, quantity,
      serviceId: typeof l.serviceId === "string" ? l.serviceId : null,
      addonId: typeof l.addonId === "string" ? l.addonId : null,
      priceSatang: money(l.priceSatang ?? 0),
    };
  });
}

type Job = { serviceId: string; label: string; rateSatang: number };
/**
 * The booking's service changed: its old line gives way to the new one, keeping
 * who shares it. Other lines stay. A hand-edited old line is only replaced when
 * `force` is set; until then `blocked` comes back true.
 */
export function swapService(lines: CommissionLineInput[], oldServiceId: string, next: Job, force = false): { lines: CommissionLineInput[]; blocked: boolean } {
  const old = lines.find(l => l.serviceId === oldServiceId);
  const blocked = !force && old?.basis === "MANUAL";
  const rest = lines.filter(l => l !== old);
  if (next.rateSatang <= 0 || rest.some(l => l.serviceId === next.serviceId)) return { lines: rest, blocked };
  const line: CommissionLineInput = {
    label: next.label, serviceId: next.serviceId, addonId: null, priceSatang: 0, quantity: 1, amountSatang: next.rateSatang, basis: "RATE",
    shares: old?.shares.length ? rescaleShares(old.shares, next.rateSatang) : [],
  };
  const at = old ? lines.indexOf(old) : 0;
  return { lines: [...rest.slice(0, at), line, ...rest.slice(at)], blocked };
}
