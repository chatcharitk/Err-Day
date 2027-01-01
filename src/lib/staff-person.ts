import { prisma } from "@/lib/prisma";
import { BRANCH_ORDER } from "@/lib/branch-order";
import type { Prisma } from "@/generated/prisma/client";

/**
 * One employee can own several Staff rows — one per branch they work at (วัน,
 * เอิร์น). Rows that share a phone number are the same PERSON; the portal, pay
 * view and pay slips all work per person, not per row.
 */
export function phoneDigits(phone: string | null | undefined): string {
  return (phone ?? "").replace(/\D/g, "");
}

/** Stable key for a person: their phone digits, or the row id when there's no usable phone. */
export function personKeyOf(staff: { id: string; phone: string | null }): string {
  const d = phoneDigits(staff.phone);
  return d.length >= 9 ? d : staff.id;
}

export interface StaffPerson {
  key: string;
  name: string;
  staffIds: string[];
  branchIds: string[];
}

/**
 * All Staff rows belonging to the same person as `staffId` (active or not, so
 * history from a retired branch row still counts).
 */
export async function personForStaff(staffId: string): Promise<StaffPerson | null> {
  const me = await prisma.staff.findUnique({ where: { id: staffId }, select: { id: true, name: true, phone: true, branchId: true } });
  if (!me) return null;
  const key = personKeyOf(me);
  const rows = key === me.id
    ? [me]
    : (await prisma.staff.findMany({ where: { phone: { not: null } }, select: { id: true, name: true, phone: true, branchId: true }, orderBy: { branch: BRANCH_ORDER } }))
        .filter(r => personKeyOf(r) === key);
  return {
    key,
    name: me.name,
    staffIds: rows.map(r => r.id),
    branchIds: [...new Set(rows.map(r => r.branchId))],
  };
}

/** Every person who has at least one active Staff row, grouped. */
export async function activePeople(): Promise<StaffPerson[]> {
  const rows = await prisma.staff.findMany({
    where: { isActive: true },
    select: { id: true, name: true, phone: true, branchId: true },
    orderBy: [{ name: "asc" }, { branch: BRANCH_ORDER }],
  });
  const byKey = new Map<string, StaffPerson>();
  for (const r of rows) {
    const key = personKeyOf(r);
    const p = byKey.get(key) ?? { key, name: r.name, staffIds: [], branchIds: [] };
    p.staffIds.push(r.id);
    if (!p.branchIds.includes(r.branchId)) p.branchIds.push(r.branchId);
    byKey.set(key, p);
  }
  return [...byKey.values()];
}

/** "0812345678" → "•••-•••-5678" — enough for staff to tell customers apart without exposing the number. */
export function maskPhone(phone: string | null | undefined): string {
  const d = phoneDigits(phone);
  if (d.length < 4) return "";
  return `•••-•••-${d.slice(-4)}`;
}

// ── One person, many branch rows: keep the shared fields in step ────────────

type Db = Prisma.TransactionClient | typeof prisma;

/**
 * Fields that belong to the PERSON, not the branch row: editing them on any
 * row updates every row of that person. Shifts, bookings, attendance and daily
 * payouts stay per branch row.
 */
export const PERSON_FIELDS = [
  "name", "phone", "avatarUrl", "commissionRate", "passcodeHash", "passcodeEnc",
  "payType", "baseSatang", "payCadence", "otRateSatang", "normalWorkMinutes", "weeklyOff",
] as const;

/** Every row id (active or not) of the person that owns `staffId`. */
export async function personRowIds(staffId: string, db: Db = prisma): Promise<string[]> {
  const me = await db.staff.findUnique({ where: { id: staffId }, select: { id: true, phone: true } });
  if (!me) return [];
  const key = personKeyOf(me);
  if (key === me.id) return [me.id];
  const rows = await db.staff.findMany({ where: { phone: { not: null } }, select: { id: true, phone: true } });
  return rows.filter(r => personKeyOf(r) === key).map(r => r.id);
}

/**
 * The row whose shared fields are the person's truth: the active row with a
 * base pay set and the most bookings (ties → most shifts).
 */
export async function mainRowOf(ids: string[], db: Db = prisma) {
  const rows = await db.staff.findMany({
    where: { id: { in: ids } },
    include: { _count: { select: { bookings: true, shifts: true } } },
  });
  rows.sort((a, b) =>
    Number(b.isActive) - Number(a.isActive)
    || Number(b.baseSatang > 0) - Number(a.baseSatang > 0)
    || Number(!!b.passcodeHash) - Number(!!a.passcodeHash)
    || b._count.bookings - a._count.bookings
    || b._count.shifts - a._count.shifts);
  return rows[0] ?? null;
}

/** Shared-field values of a row, ready to copy onto another row. */
export function personFieldsOf(row: Record<(typeof PERSON_FIELDS)[number], unknown>) {
  return Object.fromEntries(PERSON_FIELDS.map(f => [f, row[f]])) as Prisma.StaffUncheckedUpdateInput;
}
