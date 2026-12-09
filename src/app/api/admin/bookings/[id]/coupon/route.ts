import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAdmin } from "@/lib/admin-auth";
import { bangkokYmdOf, hasMemberPricingOnDate, serviceMemberRate } from "@/lib/member-pricing";
import { resolveServicePrice } from "@/lib/promotions";
import { quoteCoupon } from "@/lib/coupon-rules";
import { bookingRuleProblem, campaignByCode, couponNote, holdCampaignCoupon, lockCampaignSlot } from "@/lib/coupon-booking";
import type { CouponCampaign, Prisma } from "@/generated/prisma/client";

type Params = { params: Promise<{ id: string }> };
type Tx = Prisma.TransactionClient;

/**
 * Staff enter a special code (FREEFLOW, JINNIE100 …) for the customer.
 *   POST   { code } — the booking takes the code exactly as if the customer had
 *                     typed it online: same rules, the day's slot, 1 person 1
 *                     right, the discount off the saved price, the customer
 *                     holds the coupon so POS applies it at checkout.
 *   DELETE           — take the code off again (typo / wrong booking): the slot
 *                     frees up and the price goes back.
 * Each change is written to FinanceAudit (entity BOOKING).
 */

const SELECT = {
  id: true, branchId: true, serviceId: true, customerId: true, date: true, status: true,
  paidAt: true, totalPrice: true, internalNotes: true, couponCampaignId: true,
  customer: { select: { name: true, phone: true } },
  service:  { select: { category: true } },
  addons:   { select: { price: true } },
} as const;

type Row = Prisma.BookingGetPayload<{ select: typeof SELECT }>;

const fail = (error: string, status = 409) => NextResponse.json({ error }, { status });

/** Walk-ins booked without a phone are anonymous — a code needs a real customer. */
const isAnonymousWalkin = (c: { name: string; phone: string }) =>
  c.name.trim().toLowerCase() === "walk-in" || (c.phone.startsWith("walkin-") && !c.name.trim());

/** What the code takes off this booking, and its normal total — same as the online booking page. */
async function quote(tx: Tx, c: CouponCampaign, b: Row) {
  const ymd = bangkokYmdOf(b.date);
  const addons = b.addons.reduce((s, a) => s + a.price, 0);
  const bs = await tx.branchService.findUnique({
    where:  { branchId_serviceId: { branchId: b.branchId, serviceId: b.serviceId } },
    select: { price: true, service: { select: { memberPrice: true, memberDiscountPercent: true } } },
  });
  const servicePrice = bs
    ? resolveServicePrice({
        serviceId: b.serviceId, appointmentDate: ymd, listPrice: bs.price,
        memberPrice: serviceMemberRate({ price: bs.price, ...bs.service }),
        isMember: await hasMemberPricingOnDate(tx, b.customerId, ymd),
      })
    : Math.max(0, b.totalPrice - addons);
  const off = quoteCoupon(c, [
    { serviceId: b.serviceId, category: b.service.category, amountSatang: servicePrice },
    ...b.addons.map((a) => ({ serviceId: null, category: null, amountSatang: a.price })),
  ]).discountSatang;
  return { off, normalTotal: servicePrice + addons };
}

export async function POST(request: Request, { params }: Params) {
  try {
    const me = await requireAdmin();
    const { id } = await params;
    const { code } = await request.json().catch(() => ({}));
    const campaign = await campaignByCode(code);
    if (!campaign || !campaign.bookable) return fail("ไม่พบโค้ดนี้");

    const out = await prisma.$transaction(async (tx) => {
      const b = await tx.booking.findUnique({ where: { id }, select: SELECT });
      if (!b) return { error: "ไม่พบคิวนี้", status: 404 };
      if (b.status === "CANCELLED") return { error: "คิวนี้ยกเลิกแล้ว" };
      if (b.paidAt) return { error: "คิวนี้ชำระเงินแล้ว ใส่โค้ดย้อนหลังไม่ได้" };
      if (b.couponCampaignId) return { error: "คิวนี้ใส่โค้ดไว้แล้ว — เอาโค้ดเดิมออกก่อน" };
      if (isAnonymousWalkin(b.customer)) {
        return { error: "โค้ดผูกกับลูกค้า 1 คน 1 สิทธิ์ — ใส่ชื่อและเบอร์ลูกค้าในคิวนี้ก่อน" };
      }
      const ymd = bangkokYmdOf(b.date);
      const rule = bookingRuleProblem(campaign, {
        branchId: b.branchId, serviceId: b.serviceId, category: b.service.category, ymd,
      });
      if (rule) return { error: rule };
      const taken = await lockCampaignSlot(tx, campaign, { ymd, customerId: b.customerId, excludeBookingId: b.id });
      if (taken) return { error: taken };

      const { off } = await quote(tx, campaign, b);
      const totalPrice = Math.max(0, b.totalPrice - off);
      const internalNotes = [b.internalNotes, `${couponNote(campaign)} · ใส่โดย ${me.name}`].filter(Boolean).join("\n");
      await tx.booking.update({
        where: { id: b.id },
        data:  { couponCampaignId: campaign.id, totalPrice, internalNotes },
      });
      await holdCampaignCoupon(tx, campaign, b.customerId);
      await tx.financeAudit.create({
        data: {
          entity: "BOOKING", recordId: b.id, action: "COUPON_ADD", actor: me.username,
          before: { totalPrice: b.totalPrice },
          after:  { totalPrice, couponCode: campaign.code, campaignId: campaign.id },
        },
      });
      return { totalPrice, internalNotes };
    });

    if ("error" in out) return fail(out.error!, out.status);
    return NextResponse.json({ coupon: { code: campaign.code, name: campaign.name }, totalPrice: out.totalPrice, internalNotes: out.internalNotes });
  } catch (e) {
    if (e instanceof Response) return e;
    console.error(e);
    return fail("บันทึกโค้ดไม่สำเร็จ", 500);
  }
}

export async function DELETE(_request: Request, { params }: Params) {
  try {
    const me = await requireAdmin();
    const { id } = await params;

    const out = await prisma.$transaction(async (tx) => {
      const b = await tx.booking.findUnique({ where: { id }, select: SELECT });
      if (!b) return { error: "ไม่พบคิวนี้", status: 404 };
      if (!b.couponCampaignId) return { error: "คิวนี้ไม่ได้ใช้โค้ด" };
      if (b.paidAt) return { error: "คิวนี้ชำระเงินแล้ว เอาโค้ดออกไม่ได้" };
      const campaign = await tx.couponCampaign.findUniqueOrThrow({ where: { id: b.couponCampaignId } });

      // Price back: exactly what adding the code took off when staff added it
      // here; for a code the customer typed online, the code's discount again
      // (never above the booking's normal total).
      const added = await tx.financeAudit.findFirst({
        where:   { entity: "BOOKING", recordId: b.id, action: "COUPON_ADD" },
        orderBy: { createdAt: "desc" },
        select:  { before: true, after: true },
      });
      const before = added?.before as { totalPrice?: number } | null;
      const after  = added?.after  as { totalPrice?: number; campaignId?: string } | null;
      let totalPrice: number;
      if (after?.campaignId === campaign.id && typeof before?.totalPrice === "number" && typeof after.totalPrice === "number") {
        totalPrice = b.totalPrice + (before.totalPrice - after.totalPrice);
      } else {
        const { off, normalTotal } = await quote(tx, campaign, b);
        totalPrice = Math.max(b.totalPrice, Math.min(normalTotal, b.totalPrice + off));
      }

      const tag = couponNote(campaign);
      const notes = (b.internalNotes ?? "").split("\n").filter((l) => !l.startsWith(tag)).join("\n").trim();
      await tx.booking.update({
        where: { id: b.id },
        data:  { couponCampaignId: null, totalPrice, internalNotes: notes || null },
      });

      // The customer was handed the coupon by this booking — take it back if
      // nothing else uses it, so the right is theirs again.
      const otherHold = await tx.booking.findFirst({
        where:  { couponCampaignId: campaign.id, customerId: b.customerId, status: { not: "CANCELLED" } },
        select: { id: true },
      });
      if (!otherHold) {
        await tx.coupon.deleteMany({
          where: { campaignId: campaign.id, customerId: b.customerId, source: "BOOKING", usesUsed: 0 },
        });
      }
      await tx.financeAudit.create({
        data: {
          entity: "BOOKING", recordId: b.id, action: "COUPON_REMOVE", actor: me.username,
          before: { totalPrice: b.totalPrice, couponCode: campaign.code, campaignId: campaign.id },
          after:  { totalPrice },
        },
      });
      return { totalPrice, internalNotes: notes || null };
    });

    if ("error" in out) return fail(out.error!, out.status);
    return NextResponse.json({ coupon: null, totalPrice: out.totalPrice, internalNotes: out.internalNotes });
  } catch (e) {
    if (e instanceof Response) return e;
    console.error(e);
    return fail("เอาโค้ดออกไม่สำเร็จ", 500);
  }
}
