import { MEMBER_EXCEPT_WASH_SKU } from "@/lib/member-scope";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { verifyLineAccessToken } from "@/lib/line-auth";
import { findActivePackages } from "@/lib/packages";
import { startOfTodayUTC } from "@/lib/utils";
import { SALE_ONLY_SKUS } from "@/lib/capacity";

export async function POST(request: Request) {
  const body = await request.json().catch(() => null) as { lineAccessToken?: unknown } | null;
  const lineProfile = await verifyLineAccessToken(body?.lineAccessToken);
  if (!lineProfile) {
    return NextResponse.json({ error: "invalid_line_session" }, { status: 401 });
  }

  const customer = await prisma.customer.findUnique({
    where: { lineUserId: lineProfile.userId },
    include: {
      membership: true,
      bookings: {
        where: { serviceId: { notIn: SALE_ONLY_SKUS } },
        // Explicitly omit Booking.internalNotes from this customer response.
        select: {
          id: true,
          branchId: true,
          serviceId: true,
          date: true,
          startTime: true,
          endTime: true,
          status: true,
          notes: true,
          branch: { select: { name: true, phone: true } },
          service: { select: { id: true, name: true, nameTh: true, category: true } },
          addons: { include: { addon: { select: { id: true, name: true, nameTh: true } } } },
        },
        orderBy: [{ date: "desc" }, { startTime: "asc" }],
      },
    },
  });

  if (!customer) {
    return NextResponse.json({ customer: null, membership: null, packages: [], bookings: [] });
  }

  const activePackages = await findActivePackages(customer.id);
  const visibleMembership = customer.membership && !customer.membership.pendingActivation
    ? customer.membership
    : null;

  return NextResponse.json({
    customer: {
      name: customer.name,
      nickname: customer.nickname,
      phone: customer.phone,
      dateOfBirth: customer.dateOfBirth?.toISOString() ?? null,
    },
    membership: visibleMembership ? {
      label: visibleMembership.label,
      expiresAt: visibleMembership.expiresAt?.toISOString() ?? null,
      isExpired: visibleMembership.expiresAt ? visibleMembership.expiresAt < startOfTodayUTC() : false,
    } : null,
    packages: activePackages.map(item => ({
      id: item.id,
      nameTh: item.spec.nameTh,
      memberPricing: !item.spec.voucher,
      exceptWash: item.packageSku === MEMBER_EXCEPT_WASH_SKU,
      expiresAt: item.expiresAt.toISOString(),
      usagesUsed: item.usagesUsed,
      usagesLeft: item.usagesLeft,
      usageLimit: item.usageLimit,
    })),
    bookings: customer.bookings,
  });
}
