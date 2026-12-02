import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { bangkokTodayKey } from "@/lib/member-pricing";
import { campaignPhase, ymdOf } from "@/lib/coupon-rules";

/**
 * GET /api/coupons/offers?branchId= — which services at this branch have a code
 * customers can type on the booking page. Never reveals the codes themselves:
 * the page only uses this to decide whether to show the "มีโค้ด?" box.
 */
export async function GET(request: Request) {
  const branchId = new URL(request.url).searchParams.get("branchId") ?? "";
  const today = bangkokTodayKey();
  const rows = await prisma.couponCampaign.findMany({
    where:  { isActive: true, bookable: true },
    select: { isActive: true, validFrom: true, validUntil: true, branchIds: true, serviceIds: true, categories: true },
  });
  const offers = rows
    .filter(c => ymdOf(c.validUntil) >= today && campaignPhase(c, today) !== "inactive")
    .filter(c => c.branchIds.length === 0 || c.branchIds.includes(branchId))
    .map(c => ({ serviceIds: c.serviceIds, categories: c.categories }));
  return NextResponse.json({ offers });
}
