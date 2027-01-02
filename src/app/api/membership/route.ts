import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAdmin } from "@/lib/admin-auth";
import { findActivePackages } from "@/lib/packages";
import { hasMemberPricingOnDate } from "@/lib/member-pricing";
import { MEMBER_EXCEPT_WASH_SKU } from "@/lib/member-scope";

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const phone = searchParams.get("phone");
  // Appointment day the caller is pricing for ("YYYY-MM-DD"). Member pricing is
  // judged on that day, not on whenever the booking happens to be made.
  const dateParam = searchParams.get("date");
  const priceDate = dateParam && /^\d{4}-\d{2}-\d{2}/.test(dateParam) ? dateParam.slice(0, 10) : null;

  if (!phone) return NextResponse.json({ error: "phone required" }, { status: 400 });

  const customer = await prisma.customer.findUnique({
    where: { phone },
    // This route is public (the booking page asks it for member pricing), so it
    // lists what may leave the server. Never add notes, email, birthday, LINE id
    // or anything else that belongs to the shop or the customer alone.
    select: {
      id: true,
      name: true,
      phone: true,
      membership: { include: { tier: true } },
      bookings: {
        where: { status: "COMPLETED" },
        orderBy: { date: "desc" },
        take: 5,
        select: {
          id: true,
          date: true,
          service: { select: { name: true } },
          branch:  { select: { name: true } },
        },
      },
    },
  });

  if (!customer) return NextResponse.json({ error: "not_found" }, { status: 404 });

  const activePackages = await findActivePackages(customer.id);
  const today = new Date();
  today.setUTCHours(0, 0, 0, 0);
  const membership = customer.membership;
  const hasActiveMembership = !!membership
    && !membership.pendingActivation
    && (!membership.expiresAt || membership.expiresAt >= today)
    && (membership.usagesAllowed === 0 || membership.usagesUsed < membership.usagesAllowed);
  return NextResponse.json({
    ...customer,
    // Active packages receive the same service pricing as the ฿990 membership,
    // even when the selected service is not redeemed from the package.
    // true | false | "except-wash" (see member-scope.ts).
    hasMemberPricing: priceDate
      ? await hasMemberPricingOnDate(prisma, customer.id, priceDate)
      : hasActiveMembership || activePackages.some(p => !p.spec.voucher && p.packageSku !== MEMBER_EXCEPT_WASH_SKU)
        || (activePackages.some(p => p.packageSku === MEMBER_EXCEPT_WASH_SKU) && "except-wash"),
    packages: activePackages.map(p => ({
      id:               p.id,
      sku:              p.packageSku,
      nameTh:           p.spec.nameTh,
      coversServiceIds: p.spec.coversServiceIds,
      startedAt:        p.startedAt.toISOString(),
      expiresAt:        p.expiresAt.toISOString(),
      usagesUsed:       p.usagesUsed,
      usageLimit:       p.usageLimit,
      usagesLeft:       p.usagesLeft,
    })),
  });
}

export async function POST(request: Request) {
  const gate = await requireAdmin().catch((e: unknown) => e as Response);
  if (gate instanceof Response) return gate;

  const { phone, name } = await request.json();
  if (!phone || !name) return NextResponse.json({ error: "Missing fields" }, { status: 400 });

  const bronzeTier = await prisma.membershipTier.findFirst({ where: { id: "tier-bronze" } });
  if (!bronzeTier) return NextResponse.json({ error: "Tiers not set up" }, { status: 500 });

  const customer = await prisma.customer.upsert({
    where: { phone },
    update: {},
    create: { name, phone },
  });

  const membership = await prisma.membership.upsert({
    where: { customerId: customer.id },
    update: {},
    // Registration alone is not payment. POS/admin activation must explicitly
    // clear this flag before member pricing is granted.
    create: { customerId: customer.id, tierId: bronzeTier.id, points: 0, pendingActivation: true },
    include: { tier: true },
  });

  return NextResponse.json({ customer, membership }, { status: 201 });
}
