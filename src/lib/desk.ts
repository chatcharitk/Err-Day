/**
 * Shared data layer for the front-desk board (`/desk`) and the admin live
 * staff-load view (`/admin/live`).
 *
 * Time convention (see CLAUDE.md): a booking's `date` is stored at *noon* of the
 * Bangkok calendar day; the server runs in UTC, slot times are local "HH:mm".
 * We compute "today in Bangkok" by shifting now by +7h and reading UTC fields,
 * then query the `date` column with a UTC day-bounds range that always brackets
 * the noon-stored value regardless of the runtime timezone.
 */

import { loadHeldMemberships } from "@/lib/membership-held";
import { prisma } from "@/lib/prisma";
import { SALE_ONLY_SKUS } from "@/lib/capacity";

const BKK_OFFSET_MS = 7 * 60 * 60 * 1000;

export function bangkokNow(): Date {
  return new Date(Date.now() + BKK_OFFSET_MS);
}

/** Bangkok calendar day as "YYYY-MM-DD". */
export function bangkokTodayYmd(): string {
  const d = bangkokNow();
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}-${String(d.getUTCDate()).padStart(2, "0")}`;
}

/** Current Bangkok local "HH:mm" (e.g. for walk-in start time). */
export function bangkokNowHm(): string {
  const d = bangkokNow();
  return `${String(d.getUTCHours()).padStart(2, "0")}:${String(d.getUTCMinutes()).padStart(2, "0")}`;
}

/** The noon Date a booking on `ymd` is stored as (matches api/bookings create). */
export function bookingDateForYmd(ymd: string): Date {
  return new Date(ymd + "T12:00:00");
}

/** [gte, lt) UTC day bounds that bracket a noon-stored booking `date` for `ymd`. */
function dayRange(ymd: string): { gte: Date; lt: Date } {
  const gte = new Date(ymd + "T00:00:00.000Z");
  const lt  = new Date(gte.getTime() + 24 * 60 * 60 * 1000);
  return { gte, lt };
}

// ── Walk-in detection ────────────────────────────────────────────────────────
// Walk-ins booked without a phone get a synthetic phone `walkin-<ts>` and the
// placeholder name "Walk-in" (see api/bookings) — only those are anonymous.
// Customers imported without a phone (`walkin-import-…`, `walkin-imp-…`) are
// real people with names and sometimes memberships: show them normally and
// just hide the synthetic phone.
function isWalkinCustomer(name: string, phone: string): boolean {
  const n = name.trim().toLowerCase();
  return n === "walk-in" || (phone.startsWith("walkin-") && !n);
}
const hasRealPhone = (phone: string) => !phone.startsWith("walkin-");

// ── Types ────────────────────────────────────────────────────────────────────

export type DeskStatus = "WAITING" | "IN_SERVICE" | "DONE";

export type MemberStatus = "active" | "expired" | "none";

export interface DeskBooking {
  id:               string;
  startTime:        string;
  endTime:          string;
  status:           string;       // raw BookingStatus
  deskStatus:       DeskStatus;
  staffId:          string | null;
  staffName:        string | null;
  checkedInAt:      string | null; // ISO
  /** ISO — payment received (admin-only flows set this). null on a DONE
   *  booking = finished but not paid yet; the board shows a read-only badge. */
  paidAt:           string | null;
  customerName:     string;
  customerNickname: string | null;
  customerPhone:    string | null; // null for anonymous walk-ins
  isWalkin:         boolean;
  /** Membership status of the booking's customer — shown on upcoming cards.
   *  active = สมาชิก, expired = หมดอายุ, none = ทั่วไป / walk-in. */
  memberStatus:     MemberStatus;
  /** Remaining uses on the customer's active 5-visit package, or null when
   *  they do not currently have one. Displayed prominently on the desk. */
  fiveVisitPackageUsesLeft: number | null;
  /** Paid a membership in advance that has not been switched on yet — the
   *  desk tells staff to get it activated before the customer pays. */
  heldMembership:   boolean;
  /** Special code this booking uses (FREEFLOW, JINNIE100 …). */
  coupon:           { code: string; name: string } | null;
  serviceName:      string;
  serviceId:        string;
  notes:            string | null;
  /** ค่าเชียร์ already recorded on this booking. */
  cheers:           { id: string; serviceId: string; serviceName: string; staffId: string; staffName: string; amountSatang: number }[];
}

/** Membership status for a customer's membership row (inclusive expiry). */
function memberStatusOf(
  mem: { expiresAt: Date | null; pendingActivation: boolean; usagesUsed: number; usagesAllowed: number } | null,
  todayUTC: Date,
): MemberStatus {
  if (!mem || mem.pendingActivation) return "none";
  const lapsed = (mem.expiresAt != null && mem.expiresAt < todayUTC)
    || (mem.usagesAllowed > 0 && mem.usagesUsed >= mem.usagesAllowed);
  return lapsed ? "expired" : "active";
}

export interface StaffLoad {
  staffId:   string;
  name:      string;
  taken:     number; // customers checked in to this staff today (in service + done)
  inService: number;
  done:      number;
}

export interface DeskStaff {
  id:     string;
  name:   string;
  /** Today's shift(s) at this branch, e.g. "10:00–21:00"; null = not on today's schedule. */
  shift:  string | null;
  /** Working today: on the schedule, or already has a customer here today.
   *  The desk offers these first and folds everyone else under "คนอื่น". */
  onDuty: boolean;
}

export interface DeskBoardData {
  branchId: string;
  todayYmd: string;
  staff:    DeskStaff[];
  /** Services that pay ค่าเชียร์ (Davines Spa, PJOLI…) — the board's cheer picker. */
  cheerServices: { id: string; name: string; cheerSatang: number }[];
  bookings: DeskBooking[];
  load:     StaffLoad[];
}

// ── Derivation ───────────────────────────────────────────────────────────────

function deriveDeskStatus(status: string, checkedInAt: Date | null): DeskStatus {
  if (status === "COMPLETED") return "DONE";
  if (checkedInAt) return "IN_SERVICE";
  return "WAITING";
}

/** Pure: per-staff load from the day's board bookings (includes zero-count staff). */
export function computeLoad(
  staff: { id: string; name: string }[],
  bookings: DeskBooking[],
): StaffLoad[] {
  const map = new Map<string, StaffLoad>(
    staff.map(s => [s.id, { staffId: s.id, name: s.name, taken: 0, inService: 0, done: 0 }]),
  );
  for (const b of bookings) {
    if (!b.staffId) continue;
    // "Taken" = the customer actually showed up: checked in at the board, OR
    // completed through any path (POS/admin checkout sets no checkedInAt, but a
    // finished service still counts toward the stylist's load for the day).
    if (b.checkedInAt == null && b.deskStatus !== "DONE") continue;
    const row = map.get(b.staffId);
    if (!row) continue; // staff no longer active at the branch — skip
    row.taken += 1;
    if (b.deskStatus === "DONE") row.done += 1;
    else row.inService += 1;
  }
  return Array.from(map.values());
}

// ── Loaders ──────────────────────────────────────────────────────────────────

/**
 * Cheap change-detection fingerprint for one branch's board: one indexed
 * aggregate over today's bookings instead of the full 2-query board load.
 * Any booking create/update (check-in, finish, undo, paid, cancel — all touch
 * Booking.updatedAt) changes the fingerprint; the Bangkok day is included so
 * midnight rollover always invalidates. Staff-list edits are NOT covered —
 * they're rare and picked up by the next real change or device wake.
 */
export async function deskBoardEtag(branchId: string): Promise<string> {
  const ymd = bangkokTodayYmd();
  const { gte, lt } = dayRange(ymd);
  const agg = await prisma.booking.aggregate({
    where: {
      branchId,
      date:      { gte, lt },
      status:    { notIn: ["CANCELLED", "NO_SHOW"] },
      serviceId: { notIn: SALE_ONLY_SKUS },
    },
    _count: true,
    _max:   { updatedAt: true },
  });
  return `${ymd}:${agg._count}:${agg._max.updatedAt?.getTime() ?? 0}`;
}

/** Today's board for one branch: active staff, today's bookings, per-staff load. */
export async function loadDeskBoard(branchId: string): Promise<DeskBoardData> {
  const ymd = bangkokTodayYmd();
  const { gte, lt } = dayRange(ymd);
  const todayUTC = new Date(); todayUTC.setUTCHours(0, 0, 0, 0);

  const [staffRows, shifts, rows, cheerServices] = await Promise.all([
    prisma.staff.findMany({
      where:   { branchId, isActive: true },
      orderBy: { name: "asc" },
      select:  { id: true, name: true },
    }),
    prisma.staffShift.findMany({
      where:   { date: { gte, lt }, staff: { branchId, isActive: true } },
      orderBy: { startTime: "asc" },
      select:  { staffId: true, startTime: true, endTime: true },
    }),
    prisma.booking.findMany({
      where: {
        branchId,
        date:      { gte, lt },
        status:    { notIn: ["CANCELLED", "NO_SHOW"] },
        serviceId: { notIn: SALE_ONLY_SKUS },
      },
      orderBy: [{ startTime: "asc" }, { createdAt: "asc" }],
      select: {
        id: true, startTime: true, endTime: true, status: true,
        staffId: true, checkedInAt: true, paidAt: true, internalNotes: true, customerId: true,
        service:  { select: { name: true, nameTh: true } },
        customer: {
          select: {
            name: true, nickname: true, phone: true,
            membership: { select: { expiresAt: true, pendingActivation: true, usagesUsed: true, usagesAllowed: true } },
            packages: {
              where: {
                packageSku: "svc-pkg5",
                closedAt: null,
                pendingActivation: false,
                expiresAt: { gte: todayUTC },
              },
              select: { usagesUsed: true, usageLimit: true },
              orderBy: { startedAt: "desc" },
              take: 1,
            },
          },
        },
        staff:    { select: { id: true, name: true } },
        serviceId: true,
        couponCampaign: { select: { code: true, name: true } },
        cheers:   { select: { id: true, serviceId: true, staffId: true, amountSatang: true, service: { select: { name: true, nameTh: true } }, staff: { select: { name: true } } } },
      },
    }),
    prisma.service.findMany({
      where:   { cheerSatang: { gt: 0 }, isActive: true },
      select:  { id: true, name: true, nameTh: true, cheerSatang: true },
      orderBy: { cheerSatang: "desc" },
    }),
  ]);

  // Who's working here today — shifts first, plus anyone already given a customer.
  const shiftText = new Map<string, string>();
  for (const sh of shifts) {
    const t = `${sh.startTime}–${sh.endTime}`;
    shiftText.set(sh.staffId, shiftText.has(sh.staffId) ? `${shiftText.get(sh.staffId)}, ${t}` : t);
  }
  const withCustomer = new Set(rows.map(b => b.staffId).filter((id): id is string => !!id));
  const firstStart = (id: string) => shifts.find(sh => sh.staffId === id)?.startTime ?? "99:99";
  const staff: DeskStaff[] = staffRows
    .map(s => ({ ...s, shift: shiftText.get(s.id) ?? null, onDuty: shiftText.has(s.id) || withCustomer.has(s.id) }))
    // On duty first (earliest shift first), then everyone else by name.
    .sort((a, b) => Number(b.onDuty) - Number(a.onDuty) || firstStart(a.id).localeCompare(firstStart(b.id)) || a.name.localeCompare(b.name, "th"));

  const held = await loadHeldMemberships(rows.map(b => b.customerId));

  const bookings: DeskBooking[] = rows.map(b => {
    const walkin = isWalkinCustomer(b.customer.name, b.customer.phone);
    const fiveVisitPackage = b.customer.packages.find(p => p.usagesUsed < p.usageLimit);
    const fiveVisitPackageUsesLeft = fiveVisitPackage
      ? Math.max(0, fiveVisitPackage.usageLimit - fiveVisitPackage.usagesUsed)
      : null;
    const membershipStatus = memberStatusOf(b.customer.membership, todayUTC);
    return {
      id:               b.id,
      startTime:        b.startTime,
      endTime:          b.endTime,
      status:           b.status as string,
      deskStatus:       deriveDeskStatus(b.status as string, b.checkedInAt),
      staffId:          b.staffId,
      staffName:        b.staff?.name ?? null,
      checkedInAt:      b.checkedInAt ? b.checkedInAt.toISOString() : null,
      paidAt:           b.paidAt ? b.paidAt.toISOString() : null,
      customerName:     walkin ? "ลูกค้าวอร์คอิน" : b.customer.name,
      customerNickname: walkin ? null : b.customer.nickname,
      customerPhone:    walkin || !hasRealPhone(b.customer.phone) ? null : b.customer.phone,
      isWalkin:         walkin,
      memberStatus:     walkin ? "none" : fiveVisitPackage ? "active" : membershipStatus,
      heldMembership:   !walkin && held.has(b.customerId),
      coupon:           b.couponCampaign,
      fiveVisitPackageUsesLeft: walkin ? null : fiveVisitPackageUsesLeft,
      serviceName:      b.service.nameTh || b.service.name,
      serviceId:        b.serviceId,
      notes:            b.internalNotes,
      cheers:           b.cheers.map(c => ({
        id: c.id, serviceId: c.serviceId, serviceName: c.service.nameTh || c.service.name,
        staffId: c.staffId, staffName: c.staff.name, amountSatang: c.amountSatang,
      })),
    };
  });

  return {
    branchId, todayYmd: ymd, staff,
    cheerServices: cheerServices.map(s => ({ id: s.id, name: s.nameTh || s.name, cheerSatang: s.cheerSatang })),
    // Load cards: people working today (or with customers). When nobody is on
    // today's schedule (shifts not planned), keep everyone.
    bookings, load: computeLoad(staff.some(s => s.onDuty) ? staff.filter(s => s.onDuty) : staff, bookings),
  };
}
