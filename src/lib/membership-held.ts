import { prisma } from "@/lib/prisma";
import { isHeldCycle } from "@/lib/membership";
import { HOLDABLE_SKUS, FIVE_PACK_SKU } from "@/lib/packages";

export interface HeldMembership {
  /** When the prepayment was taken (the POS sale). */
  paidAt: string;
  /** End of the period still running (membership or buffet), if there is one —
   *  the held period then starts the day after it. null = starts when pressed. */
  currentExpiresAt: string | null;
  /** 5-visit pack only: visits left on the pack already running. */
  currentLeft?: number;
  /** Set when what is waiting is a prepaid package rather than a membership. */
  packageId?: string;
  /** What is waiting, as shown to staff, and how many days it runs. */
  nameTh: string;
  days: number;
}

/**
 * Customers who have PAID for a membership, buffet or 5-visit pack that is not
 * switched on yet — the "pay now, activate later" hold. A membership is reported
 * first when both wait. For memberships, both cases count:
 *   - no current membership, held one waiting (membership.pendingActivation);
 *   - still a member, next period prepaid and waiting.
 * Only paid holds (open POS cycle whose sale has paidAt): an unpaid app signup
 * is also pendingActivation, but there is nothing to activate.
 */
export async function loadHeldMemberships(customerIds: string[]): Promise<Map<string, HeldMembership>> {
  const out = new Map<string, HeldMembership>();
  const ids = [...new Set(customerIds)].filter(Boolean);
  if (ids.length === 0) return out;

  await addHeldCycles(ids, out);
  await addHeldPackages(ids, out);
  return out;
}

async function addHeldCycles(ids: string[], out: Map<string, HeldMembership>) {
  const cycles = await prisma.membershipCycle.findMany({
    where: { customerId: { in: ids }, closedAt: null, paymentMethod: "POS", bookingId: { not: null } },
    select: {
      customerId: true, bookingId: true, startedAt: true, endedAt: true, closedAt: true,
      membership: { select: { pendingActivation: true, expiresAt: true } },
    },
  });
  const candidates = cycles.filter(c => isHeldCycle(c) || c.membership.pendingActivation);
  if (candidates.length === 0) return;

  const paid = await prisma.booking.findMany({
    where: { id: { in: candidates.map(c => c.bookingId!) }, paidAt: { not: null } },
    select: { id: true, paidAt: true },
  });
  const paidAt = new Map(paid.map(b => [b.id, b.paidAt!]));

  const today0 = new Date(); today0.setUTCHours(0, 0, 0, 0);
  for (const c of candidates) {
    const p = paidAt.get(c.bookingId!);
    if (!p || out.has(c.customerId)) continue;
    out.set(c.customerId, {
      paidAt: p.toISOString(),
      currentExpiresAt: !c.membership.pendingActivation && c.membership.expiresAt && c.membership.expiresAt >= today0
        ? c.membership.expiresAt.toISOString() : null,
      nameTh: "สมาชิก",
      days: 30,
    });
  }
}

/** Paid, still-pending packages (an unpaid app signup has paidAmount 0). */
async function addHeldPackages(ids: string[], out: Map<string, HeldMembership>) {
  const held = await prisma.customerPackage.findMany({
    where: {
      customerId: { in: ids }, packageSku: { in: HOLDABLE_SKUS },
      closedAt: null, pendingActivation: true, paidAmount: { gt: 0 },
    },
    select: { id: true, customerId: true, packageSku: true, bookingId: true, startedAt: true },
    orderBy: { startedAt: "asc" },
  });
  if (held.length === 0) return;

  const today0 = new Date(); today0.setUTCHours(0, 0, 0, 0);
  const [sales, running] = await Promise.all([
    prisma.booking.findMany({
      where: { id: { in: held.flatMap(h => h.bookingId ? [h.bookingId] : []) } },
      select: { id: true, paidAt: true },
    }),
    prisma.customerPackage.findMany({
      where: {
        customerId: { in: held.map(h => h.customerId) }, packageSku: { in: HOLDABLE_SKUS },
        closedAt: null, pendingActivation: false, expiresAt: { gte: today0 },
      },
      select: { customerId: true, packageSku: true, expiresAt: true, usagesUsed: true, usageLimit: true },
      orderBy: { expiresAt: "asc" },
    }),
  ]);
  const paidAt = new Map(sales.map(b => [b.id, b.paidAt]));
  // Per customer and package: an unlimited one reports its latest end date
  // (ascending order → last wins), a capped one the visits still unused.
  const runningUntil = new Map<string, Date>();
  const left = new Map<string, number>();
  for (const r of running) {
    const key = `${r.customerId}|${r.packageSku}`;
    if (r.usageLimit === 0) runningUntil.set(key, r.expiresAt);
    else left.set(key, (left.get(key) ?? 0) + Math.max(0, r.usageLimit - r.usagesUsed));
  }

  for (const h of held) {
    if (out.has(h.customerId)) continue;
    const key = `${h.customerId}|${h.packageSku}`;
    const fivePack = h.packageSku === FIVE_PACK_SKU;
    out.set(h.customerId, {
      // Entered by hand (no POS sale) → the day it was recorded.
      paidAt: ((h.bookingId && paidAt.get(h.bookingId)) || h.startedAt).toISOString(),
      currentExpiresAt: runningUntil.get(key)?.toISOString() ?? null,
      currentLeft: left.get(key) || undefined,
      packageId: h.id,
      nameTh: fivePack ? "แพ็กเกจ 5 ครั้ง" : "บุฟเฟ่ต์",
      days: fivePack ? 90 : 30,
    });
  }
}
