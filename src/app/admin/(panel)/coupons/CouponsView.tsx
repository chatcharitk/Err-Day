import { prisma } from "@/lib/prisma";
import { BRANCH_ORDER } from "@/lib/branch-order";
import { bangkokTodayKey } from "@/lib/member-pricing";
import { couponStatus } from "@/lib/coupons";
import { campaignPhase, ymdOf, ymdRange } from "@/lib/coupon-rules";
import { dayWindow } from "@/lib/coupon-booking";
import { customerLabel } from "@/lib/customer-name";
import CouponsManager from "./CouponsManager";
import VoucherHolders from "./VoucherHolders";

/** Server view shared by the desktop page and the mobile page. */
export default async function CouponsView({ selectedId, basePath, compact }: { selectedId?: string; basePath: string; compact?: boolean }) {
  const today = bangkokTodayKey();
  const [campaigns, usedAgg, categories, selected, services, branches, todayHolds] = await Promise.all([
    prisma.couponCampaign.findMany({
      orderBy: [{ isActive: "desc" }, { validUntil: "desc" }],
      include: { _count: { select: { coupons: true } } },
    }),
    prisma.couponRedemption.groupBy({
      by: ["couponId"], where: { reversedAt: null }, _count: { _all: true }, _sum: { discountSatang: true },
    }),
    prisma.service.findMany({ where: { isActive: true }, distinct: ["category"], select: { category: true }, orderBy: { category: "asc" } }),
    selectedId ? prisma.couponCampaign.findUnique({
      where: { id: selectedId },
      include: {
        coupons: {
          orderBy: { createdAt: "desc" },
          include: {
            customer: { select: { id: true, name: true, nickname: true, phone: true } },
            redemptions: {
              orderBy: { createdAt: "desc" },
              include: { booking: { select: { id: true, date: true, totalPrice: true, branch: { select: { name: true } } } } },
            },
          },
        },
      },
    }) : null,
    prisma.service.findMany({ where: { isActive: true }, select: { id: true, nameTh: true, category: true }, orderBy: [{ category: "asc" }, { nameTh: "asc" }] }),
    prisma.branch.findMany({ where: { isActive: true }, select: { id: true, name: true }, orderBy: BRANCH_ORDER }),
    // Slots taken today per campaign (daily-limited campaigns show x/limit on the card).
    prisma.booking.groupBy({
      by: ["couponCampaignId"], where: { couponCampaignId: { not: null }, status: { not: "CANCELLED" }, date: dayWindow(today) }, _count: { _all: true },
    }),
  ]);

  // Selected campaign with online booking / a daily limit: who holds which day.
  const dayBookings = selected && (selected.bookable || selected.dailyLimit != null)
    ? await prisma.booking.findMany({
        where: {
          couponCampaignId: selected.id, status: { not: "CANCELLED" },
          date: { gte: dayWindow(ymdOf(selected.validFrom)).gte, lt: dayWindow(ymdOf(selected.validUntil)).lt },
        },
        select: {
          id: true, date: true, startTime: true, status: true, paidAt: true,
          branch: { select: { name: true } }, customer: { select: { name: true, nickname: true } },
        },
        orderBy: [{ date: "asc" }, { startTime: "asc" }],
      })
    : [];

  // Redemption totals per campaign (via coupon → campaign).
  const couponCampaign = new Map(
    (await prisma.coupon.findMany({ where: { id: { in: usedAgg.map(u => u.couponId) } }, select: { id: true, campaignId: true } }))
      .map(c => [c.id, c.campaignId]),
  );
  const totals = new Map<string, { uses: number; discount: number }>();
  for (const u of usedAgg) {
    const cid = couponCampaign.get(u.couponId);
    if (!cid) continue;
    const t = totals.get(cid) ?? { uses: 0, discount: 0 };
    t.uses += u._count._all;
    t.discount += u._sum.discountSatang ?? 0;
    totals.set(cid, t);
  }

  return (
    <>
    <CouponsManager
      basePath={basePath}
      compact={compact}
      today={today}
      categories={categories.map(c => c.category).filter(Boolean)}
      services={services}
      branches={branches}
      campaigns={campaigns.map(c => ({
        id: c.id, code: c.code, name: c.name, description: c.description, terms: c.terms,
        discountType: c.discountType, discountValue: c.discountValue,
        maxDiscountSatang: c.maxDiscountSatang, minSpendSatang: c.minSpendSatang, categories: c.categories,
        validFrom: ymdOf(c.validFrom), validUntil: ymdOf(c.validUntil),
        claimMode: c.claimMode, usesPerCoupon: c.usesPerCoupon, maxClaims: c.maxClaims, isActive: c.isActive,
        serviceIds: c.serviceIds, branchIds: c.branchIds, bookable: c.bookable, dailyLimit: c.dailyLimit,
        takenToday: todayHolds.find(h => h.couponCampaignId === c.id)?._count._all ?? 0,
        phase: campaignPhase(c, today),
        issued: c._count.coupons,
        uses: totals.get(c.id)?.uses ?? 0,
        discountSatang: totals.get(c.id)?.discount ?? 0,
      }))}
      selected={selected ? {
        id: selected.id,
        days: (selected.bookable || selected.dailyLimit != null)
          ? ymdRange(ymdOf(selected.validFrom), ymdOf(selected.validUntil)).map(d => ({
              date: d,
              bookings: dayBookings.filter(b => b.date.toISOString().slice(0, 10) === d).map(b => ({
                id: b.id, time: b.startTime, branch: b.branch.name, customer: customerLabel(b.customer),
                done: b.status === "COMPLETED" || !!b.paidAt, noShow: b.status === "NO_SHOW",
              })),
            }))
          : [],
        coupons: selected.coupons.map(k => ({
          id: k.id, source: k.source, createdAt: k.createdAt.toISOString(),
          usesAllowed: k.usesAllowed, usesUsed: k.usesUsed, voided: !!k.voidedAt,
          status: couponStatus(k, selected, today),
          customer: { id: k.customer.id, name: k.customer.nickname || k.customer.name, phone: k.customer.phone },
          redemptions: k.redemptions.map(r => ({
            id: r.id, at: r.createdAt.toISOString(), discountSatang: r.discountSatang, reversed: !!r.reversedAt,
            bookingId: r.booking?.id ?? null, branch: r.booking?.branch.name ?? null, billSatang: r.booking?.totalPrice ?? null,
            appOnly: r.source === "APP" && !r.booking,
          })),
        })),
      } : null}
    />
    <VoucherHolders compact={compact} />
    </>
  );
}
