import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { bookingRuleProblem, campaignByCode, campaignQuota } from "@/lib/coupon-booking";
import { couponValueLabel, ymdOf } from "@/lib/coupon-rules";

/**
 * GET /api/coupons/quota?code=&branchId=&serviceId= — a customer typed a code on
 * the booking page: check it fits this branch + service and return the slots
 * left per day (first come, first served), so they can pick a day that has one.
 */
export async function GET(request: Request) {
  const q = new URL(request.url).searchParams;
  const branchId = q.get("branchId") ?? "";
  const serviceId = q.get("serviceId") ?? "";
  const campaign = await campaignByCode(q.get("code"));
  if (!campaign || !campaign.bookable) return NextResponse.json({ error: "ไม่พบโค้ดนี้" }, { status: 404 });
  const service = await prisma.service.findUnique({ where: { id: serviceId }, select: { category: true } });
  const problem = bookingRuleProblem(campaign, { branchId, serviceId, category: service?.category ?? null });
  if (problem) return NextResponse.json({ error: problem }, { status: 400 });
  return NextResponse.json({
    code:              campaign.code,
    name:              campaign.name,
    terms:             campaign.terms,
    valueLabel:        couponValueLabel(campaign),
    discountType:      campaign.discountType,
    discountValue:     campaign.discountValue,
    maxDiscountSatang: campaign.maxDiscountSatang,
    minSpendSatang:    campaign.minSpendSatang,
    categories:        campaign.categories,
    serviceIds:        campaign.serviceIds,
    validFrom:         ymdOf(campaign.validFrom),
    validUntil:        ymdOf(campaign.validUntil),
    dailyLimit:        campaign.dailyLimit,
    days:              await campaignQuota(campaign),
  });
}
