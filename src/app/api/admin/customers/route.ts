import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { tidyCustomerName } from "@/lib/customer-name";
import { customerSearchWhere, rankCustomers } from "@/lib/customer-search";
import { isVoucherSku } from "@/lib/voucher-skus";
import { MEMBER_EXCEPT_WASH_SKU } from "@/lib/member-scope";

// GET /api/admin/customers?q=search&limit=N — search customers by name, nickname, or phone
export async function GET(request: Request) {
  const _gate = await requireAdmin().catch((e: unknown) => e as Response);
  if (_gate instanceof Response) return _gate;

  const { searchParams } = new URL(request.url);
  const q     = searchParams.get("q")?.trim() ?? "";
  const limit = Math.min(50, parseInt(searchParams.get("limit") ?? "10", 10) || 10);

  if (q.length < 1) {
    return NextResponse.json([]);
  }

  const now = new Date();

  const customers = await prisma.customer.findMany({
    where: customerSearchWhere(q),
    orderBy: { name: "asc" },
    take: 60, // wider pool, ranked below and cut to `limit`
    select: {
      id:       true,
      name:     true,
      nickname: true,
      lineDisplayName: true,
      phone:    true,
      email:    true,
      membership: {
        select: { pendingActivation: true, expiresAt: true },
      },
      // Fetch open packages — both active and still-pending (self-registered,
      // not yet paid) — so we can drive both the "แพ็กเกจ" and "รอเปิดใช้" badges.
      packages: {
        where:  { closedAt: null, OR: [{ pendingActivation: true }, { expiresAt: { gte: now } }] },
        select: { id: true, packageSku: true, pendingActivation: true, usageLimit: true, usagesUsed: true },
      },
    },
  });

  return NextResponse.json(rankCustomers(customers, q, limit).map(c => {
    const pendingPkg = c.packages.some(p => p.pendingActivation);
    const activePkg  = c.packages.some(p =>
      !p.pendingActivation && (p.usageLimit === 0 || p.usagesUsed < p.usageLimit)
    );
    // Tickets pay for one service, and the except-wash package is not full
    // member pricing: neither makes this customer a plain "member".
    const memberPkg  = c.packages.some(p =>
      !p.pendingActivation && !isVoucherSku(p.packageSku) && p.packageSku !== MEMBER_EXCEPT_WASH_SKU
      && (p.usageLimit === 0 || p.usagesUsed < p.usageLimit)
    );
    const activeMembership = !!c.membership
      && !c.membership.pendingActivation
      && (!c.membership.expiresAt || c.membership.expiresAt >= now);
    return {
      id:         c.id,
      name:       c.name,
      nickname:   c.nickname,
      phone:      c.phone,
      email:      c.email,
      // `isMember` is consumed as "eligible for member pricing" by booking/POS.
      isMember:   activeMembership || memberPkg,
      isPending:  !!c.membership?.pendingActivation || pendingPkg,
      hasPackage: activePkg,
    };
  }));
}

// POST /api/admin/customers — register a new customer
export async function POST(request: Request) {
  const _gate = await requireAdmin().catch((e: unknown) => e as Response);
  if (_gate instanceof Response) return _gate;

  try {
    const { name, nickname, phone, email, gender, dateOfBirth, pictureUrl } = await request.json();

    if (!name?.trim() || !phone?.trim()) {
      return NextResponse.json({ error: "ชื่อและเบอร์โทรจำเป็น" }, { status: 400 });
    }

    const existing = await prisma.customer.findUnique({ where: { phone: phone.trim() } });
    if (existing) {
      return NextResponse.json({ error: "เบอร์โทรนี้มีในระบบแล้ว" }, { status: 409 });
    }

    const names = tidyCustomerName(name, nickname ?? null);
    const customer = await prisma.customer.create({
      data: {
        name:        names.name,
        nickname:    names.nickname,
        phone:       phone.trim(),
        email:       email?.trim() || null,
        gender:      gender || null,
        dateOfBirth: dateOfBirth ? new Date(dateOfBirth) : null,
        pictureUrl:  pictureUrl?.trim() || null,
      },
      include: {
        _count:      { select: { bookings: true } },
        membership:  { include: { tier: true } },
      },
    });

    return NextResponse.json(customer, { status: 201 });
  } catch (error) {
    console.error(error);
    return NextResponse.json({ error: "สร้างลูกค้าไม่สำเร็จ" }, { status: 500 });
  }
}
