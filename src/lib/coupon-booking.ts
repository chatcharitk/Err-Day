import { prisma } from "@/lib/prisma";
import { bangkokTodayKey } from "@/lib/member-pricing";
import { COUPON_EXCLUDED_SKUS, couponDate, normalizeCode, ymdOf, ymdRange } from "@/lib/coupon-rules";
import type { CouponCampaign, Prisma } from "@/generated/prisma/client";

/**
 * Coupons booked online with a code (CouponCampaign.bookable). A booking that
 * uses the code holds one of the campaign's slots for its appointment day
 * (Booking.couponCampaignId) — first come, first served up to dailyLimit —
 * and the customer is given the campaign's coupon so POS applies it at checkout.
 */

type Db = Prisma.TransactionClient | typeof prisma;

/** Bookings store their day at UTC noon; this window covers that whole day. */
export function dayWindow(ymd: string) {
  const gte = new Date(ymd + "T00:00:00Z");
  return { gte, lt: new Date(gte.getTime() + 86_400_000) };
}

export function couponNote(c: Pick<CouponCampaign, "code" | "name">) {
  return `🎟 โค้ด ${c.code} (${c.name})`;
}

export async function campaignByCode(code: unknown) {
  const c = normalizeCode(code);
  return c ? prisma.couponCampaign.findUnique({ where: { code: c } }) : null;
}

/**
 * Why this code can't be booked for this branch / service (/ day, when given).
 * Thai message, or null when it can.
 */
export function bookingRuleProblem(
  c: CouponCampaign,
  a: { branchId: string; serviceId: string; category: string | null; ymd?: string },
): string | null {
  if (!c.isActive || !c.bookable) return "โค้ดนี้ใช้จองออนไลน์ไม่ได้";
  if (c.branchIds.length > 0 && !c.branchIds.includes(a.branchId)) return "โค้ดนี้ใช้ที่สาขานี้ไม่ได้";
  const covered = c.serviceIds.length > 0
    ? c.serviceIds.includes(a.serviceId)
    : c.categories.length === 0 || (!!a.category && c.categories.includes(a.category));
  // Membership / package / voucher purchases never take a coupon — booking one with
  // the code would use up the customer's one right for ฿0 off.
  if (!covered || COUPON_EXCLUDED_SKUS.has(a.serviceId)) return "โค้ดนี้ใช้กับบริการที่เลือกไม่ได้";
  if (ymdOf(c.validUntil) < bangkokTodayKey()) return "โค้ดนี้หมดอายุแล้ว";
  if (a.ymd && (a.ymd < ymdOf(c.validFrom) || a.ymd > ymdOf(c.validUntil))) {
    return `โค้ดนี้ใช้ได้เฉพาะวันที่ ${couponDate(c.validFrom)} – ${couponDate(c.validUntil)}`;
  }
  return null;
}

/** Slots taken per day: bookings holding the campaign that aren't cancelled. */
export async function campaignDayCounts(db: Db, campaignId: string, fromYmd: string, toYmd: string, excludeBookingId?: string) {
  const rows = await db.booking.findMany({
    where: {
      couponCampaignId: campaignId,
      status: { not: "CANCELLED" },
      date: { gte: dayWindow(fromYmd).gte, lt: dayWindow(toYmd).lt },
      ...(excludeBookingId ? { id: { not: excludeBookingId } } : {}),
    },
    select: { date: true },
  });
  const counts: Record<string, number> = {};
  for (const r of rows) {
    const k = r.date.toISOString().slice(0, 10);
    counts[k] = (counts[k] ?? 0) + 1;
  }
  return counts;
}

/**
 * Inside a transaction: serialise on the campaign, then check the day still has
 * a slot and (when customerId is given) that this customer hasn't already
 * booked or used it. Thai message, or null when the booking may take the slot.
 */
export async function lockCampaignSlot(
  tx: Prisma.TransactionClient,
  c: CouponCampaign,
  a: { ymd: string; customerId: string | null; excludeBookingId?: string },
): Promise<string | null> {
  // $executeRaw: pg_advisory_xact_lock returns void, which $queryRaw can't read.
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`coupon:${c.id}`})::int8)`;
  if (c.dailyLimit != null) {
    const taken = (await campaignDayCounts(tx, c.id, a.ymd, a.ymd, a.excludeBookingId))[a.ymd] ?? 0;
    if (taken >= c.dailyLimit) {
      return `สิทธิ์ ${c.code} ของวันที่ ${couponDate(new Date(a.ymd + "T12:00:00Z"))} เต็มแล้ว (${c.dailyLimit}/${c.dailyLimit}) — กรุณาเลือกวันอื่น`;
    }
  }
  if (a.customerId) {
    const other = await tx.booking.findFirst({
      where: {
        couponCampaignId: c.id, customerId: a.customerId, status: { not: "CANCELLED" },
        ...(a.excludeBookingId ? { id: { not: a.excludeBookingId } } : {}),
      },
      select: { id: true },
    });
    if (other) return `เบอร์นี้จองสิทธิ์ ${c.code} ไว้แล้ว (1 คน 1 สิทธิ์)`;
    const coupon = await tx.coupon.findUnique({
      where: { campaignId_customerId: { campaignId: c.id, customerId: a.customerId } },
      select: { usesUsed: true, usesAllowed: true, voidedAt: true },
    });
    if (coupon?.voidedAt) return `สิทธิ์ ${c.code} ของเบอร์นี้ถูกยกเลิกแล้ว`;
    if (coupon && coupon.usesUsed >= coupon.usesAllowed) return `เบอร์นี้ใช้สิทธิ์ ${c.code} ไปแล้ว (1 คน 1 สิทธิ์)`;
  }
  return null;
}

/** The customer holds the campaign's coupon from booking on; POS applies it at checkout. */
export async function holdCampaignCoupon(tx: Prisma.TransactionClient, c: CouponCampaign, customerId: string) {
  await tx.coupon.upsert({
    where:  { campaignId_customerId: { campaignId: c.id, customerId } },
    create: { campaignId: c.id, customerId, source: "BOOKING", usesAllowed: c.usesPerCoupon },
    update: {},
  });
}

/** Remaining days of the campaign from today, with slots taken — shown to customers who typed the code. */
export async function campaignQuota(c: CouponCampaign) {
  const today = bangkokTodayKey();
  const start = ymdOf(c.validFrom) > today ? ymdOf(c.validFrom) : today;
  const days = ymdRange(start, ymdOf(c.validUntil));
  if (days.length === 0) return [];
  const counts = await campaignDayCounts(prisma, c.id, days[0], days[days.length - 1]);
  return days.map(d => ({ date: d, booked: counts[d] ?? 0 }));
}
