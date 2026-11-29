import { NextResponse } from "next/server";
import { revalidateTag } from "next/cache";
import { requireAdmin } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import type { Prisma } from "@/generated/prisma/client";
import { mainRowOf, personFieldsOf, phoneDigits } from "@/lib/staff-person";

/** GET /api/admin/staff?branchId=... — list active staff for a branch */
export async function GET(request: Request) {
  const _gate = await requireAdmin().catch((e: unknown) => e as Response);
  if (_gate instanceof Response) return _gate;

  const { searchParams } = new URL(request.url);
  const branchId = searchParams.get("branchId");
  const staff = await prisma.staff.findMany({
    where: { isActive: true, ...(branchId ? { branchId } : {}) },
    select: { id: true, name: true, branchId: true },
    orderBy: { name: "asc" },
  });
  return NextResponse.json({ staff });
}

export async function POST(request: Request) {
  const _gate = await requireAdmin().catch((e: unknown) => e as Response);
  if (_gate instanceof Response) return _gate;

  try {
    const { name, phone, branchId, commissionRate } = await request.json();
    if (!name?.trim() || !branchId) {
      return NextResponse.json({ error: "Name and branch are required" }, { status: 400 });
    }
    // Same phone as someone already on the team = the same person working one
    // more branch: copy their name, PIN and pay instead of starting blank.
    const digits = phoneDigits(phone);
    const existing = digits.length >= 9
      ? (await prisma.staff.findMany({ where: { phone: { not: null } }, select: { id: true, phone: true, branchId: true, isActive: true } }))
          .filter(r => phoneDigits(r.phone) === digits)
      : [];
    if (existing.some(r => r.isActive && r.branchId === branchId)) {
      return NextResponse.json({ error: "คนนี้มีชื่ออยู่ในสาขานี้แล้ว" }, { status: 409 });
    }
    const main = existing.length ? await mainRowOf(existing.map(r => r.id)) : null;
    // Back at a branch they used to work at → bring that row (and its history) back.
    const oldHere = main ? existing.find(r => !r.isActive && r.branchId === branchId) : undefined;
    if (main && oldHere) {
      const staff = await prisma.staff.update({
        where: { id: oldHere.id },
        data: { ...personFieldsOf(main), isActive: true },
        include: { branch: true },
      });
      revalidateTag("staff", "max");
      return NextResponse.json(staff, { status: 201 });
    }
    const staff = await prisma.staff.create({
      data: main
        ? { ...(personFieldsOf(main) as Prisma.StaffUncheckedCreateInput), branchId, isActive: true }
        : {
            name: name.trim(),
            phone: phone?.trim() || null,
            branchId,
            commissionRate: commissionRate ?? 0,
          },
      include: { branch: true },
    });
    // Bust the cached per-branch staff lists (calendar/booking pickers) so the
    // new stylist appears immediately despite the long cache revalidate.
    revalidateTag("staff", "max");
    return NextResponse.json(staff, { status: 201 });
  } catch (error) {
    console.error(error);
    return NextResponse.json({ error: "Failed to create staff" }, { status: 500 });
  }
}
