import { notFound } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { BRANCH_ORDER } from "@/lib/branch-order";
import { getCachedBranchServices, getCachedBranchStaff, getCachedAddons } from "@/lib/branches-cache";
import { bangkokYmdOf, hasMemberPricingOnDate, serviceMemberRate } from "@/lib/member-pricing";
import { resolveServicePrice } from "@/lib/promotions";
import { loadHeldMemberships } from "@/lib/membership-held";
import BookingDetail from "./BookingDetail";

export const revalidate = 30;

export default async function MobileBookingDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;

  const booking = await prisma.booking.findUnique({
    where: { id },
    select: {
      id:         true,
      branchId:   true,
      customerId: true,
      serviceId:  true,
      staffId:    true,
      date:       true,
      startTime:  true,
      endTime:    true,
      status:     true,
      totalPrice: true,
      groupId:    true,
      commissionSatang: true,
      tipSatang: true,
      notes:      true,
      internalNotes: true,
      receiptUrl: true,
      receiptUrls: true,
      paidAt:     true,
      createdAt:  true,
      completedAt: true,
      activatesMembership: true,
      couponCampaign: { select: { code: true, name: true } },
      // The actual issued sales receipt — distinct from receiptUrl above,
      // which is a customer-uploaded payment slip image.
      receipts: { where: { voidedAt: null }, take: 1, select: { number: true, publicToken: true } },
      branch:   { select: { name: true } },
      service:  { select: { nameTh: true } },
      staff:    { select: { name: true } },
      customer: {
        select: {
          name:     true,
          nickname: true,
          phone:    true,
          membership: {
            select: { expiresAt: true, usagesUsed: true, usagesAllowed: true, pendingActivation: true },
          },
        },
      },
      addons: {
        select: {
          id:      true,
          addonId: true,
          price:   true,
          addon:   { select: { nameTh: true } },
        },
      },
    },
  });
  if (!booking) notFound();

  // Member pricing is judged on the booking's own date — a membership/package
  // that expires before the visit gives no discount, one that starts before it
  // does — so it is correct whenever the booking is made or viewed.
  const bookingYmd = bangkokYmdOf(booking.date);
  const isMember = await hasMemberPricingOnDate(prisma, booking.customerId, bookingYmd);

  const [branchServices, branchStaff, allAddons, branches, held] = await Promise.all([
    getCachedBranchServices(booking.branchId),
    getCachedBranchStaff(booking.branchId),
    getCachedAddons(),
    prisma.branch.findMany({ where: { isActive: true }, select: { id: true, name: true }, orderBy: BRANCH_ORDER }),
    booking.status === "CANCELLED" ? Promise.resolve(new Map()) : loadHeldMemberships([booking.customerId]),
  ]);

  // Keep the saved price in step with the customer's status ON the booking date,
  // so overview, detail and POS agree without staff clicking anything. Only unpaid
  // bookings are touched (a finished-but-unpaid one included — COMPLETED ≠ paid), and a manual price is never overridden:
  //   - eligible on the date and saved higher than the member total → lower it;
  //   - NOT eligible but the saved price is exactly the member total (a stale
  //     member price, e.g. the membership expired before the visit) → restore
  //     the regular total.
  // A booking made with a code (FREEFLOW, JINNIE100 …) already has the discount
  // taken off, so it never matches these totals — leave it alone, or a ฿890
  // JINNIE100 PJOLI could be "restored" to ฿990. POS applies the code at checkout.
  let effectiveTotalPrice = booking.totalPrice;
  if ((booking.status === "PENDING" || booking.status === "CONFIRMED" || booking.status === "COMPLETED") && !booking.paidAt && !booking.couponCampaign) {
    const bs = branchServices.find((s) => s.id === booking.serviceId);
    if (bs) {
      const rate = serviceMemberRate({
        price: bs.price, memberPrice: bs.memberPrice ?? null, memberDiscountPercent: bs.memberDiscountPercent ?? 0,
      });
      const addonsTotal = booking.addons.reduce((s, a) => s + a.price, 0);
      const priceFor = (member: boolean) => resolveServicePrice({
        serviceId: booking.serviceId, appointmentDate: bookingYmd,
        listPrice: bs.price, memberPrice: rate, isMember: member,
      }) + addonsTotal;
      const memberTotal  = priceFor(true);
      const regularTotal = priceFor(false);
      let corrected: number | null = null;
      if (isMember && memberTotal < booking.totalPrice) corrected = memberTotal;
      else if (!isMember && memberTotal < regularTotal && booking.totalPrice === memberTotal) corrected = regularTotal;
      if (corrected != null) {
        await prisma.booking.update({ where: { id: booking.id }, data: { totalPrice: corrected } });
        effectiveTotalPrice = corrected;
      }
    }
  }

  // Others booked together with this one, same day, still to come.
  const groupWith = booking.groupId
    ? (await prisma.booking.findMany({
        where: { groupId: booking.groupId, id: { not: booking.id }, date: booking.date, status: { in: ["PENDING", "CONFIRMED"] } },
        orderBy: { startTime: "asc" },
        select: { id: true, startTime: true, guestName: true, customer: { select: { name: true, nickname: true } } },
      })).map((g) => ({ id: g.id, startTime: g.startTime, name: g.guestName ?? (g.customer.nickname || g.customer.name) }))
    : [];

  const data = {
    groupWith,
    id:           booking.id,
    branchId:     booking.branchId,
    branchName:   booking.branch.name,
    customerId:   booking.customerId,
    serviceId:    booking.serviceId,
    serviceName:  booking.service.nameTh,
    staffId:      booking.staffId,
    staffName:    booking.staff?.name ?? null,
    customerName: booking.customer.name,
    customerNickname: booking.customer.nickname,
    customerPhone:booking.customer.phone,
    isMember,
    date:         `${booking.date.getFullYear()}-${String(booking.date.getMonth() + 1).padStart(2, "0")}-${String(booking.date.getDate()).padStart(2, "0")}`,
    startTime:    booking.startTime,
    endTime:      booking.endTime,
    status:       booking.status as "PENDING" | "CONFIRMED" | "CANCELLED" | "COMPLETED" | "NO_SHOW",
    totalPrice:   effectiveTotalPrice,
    commissionSatang: booking.commissionSatang,
    tipSatang: booking.tipSatang,
    notes:        booking.notes,
    internalNotes: booking.internalNotes,
    receiptUrl:   booking.receiptUrl,
    receiptUrls:  booking.receiptUrls.length > 0 ? booking.receiptUrls : booking.receiptUrl ? [booking.receiptUrl] : [],
    paidAt:       booking.paidAt ? booking.paidAt.toISOString() : null,
    createdAt:    booking.createdAt.toISOString(),
    completedAt:  booking.completedAt ? booking.completedAt.toISOString() : null,
    activatesMembership: booking.activatesMembership,
    heldMembership: held.get(booking.customerId) ?? null,
    coupon:       booking.couponCampaign,
    receipt: booking.receipts[0]
      ? { number: booking.receipts[0].number, publicToken: booking.receipts[0].publicToken }
      : null,
    addons:       booking.addons.map((a) => ({
      id:      a.id,
      addonId: a.addonId,
      name:    a.addon.nameTh,
      price:   a.price,
    })),
  };

  return (
    <BookingDetail
      booking={data}
      branchServices={branchServices.map((bs) => ({
        id:                    bs.id,
        nameTh:                bs.nameTh,
        price:                 bs.price,
        duration:              bs.duration,
        memberPrice:           bs.memberPrice ?? null,
        memberDiscountPercent: bs.memberDiscountPercent ?? 0,
      }))}
      branchStaff={branchStaff}
      allAddons={allAddons}
      branches={branches}
    />
  );
}
