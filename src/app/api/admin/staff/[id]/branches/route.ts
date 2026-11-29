import { NextResponse } from "next/server";
import { revalidateTag } from "next/cache";
import { requireAdmin } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { mainRowOf, personFieldsOf, personKeyOf, personRowIds } from "@/lib/staff-person";
import type { Prisma } from "@/generated/prisma/client";

/**
 * POST /api/admin/staff/[id]/branches  { branchId, active }
 *
 * Add or remove a branch for the PERSON who owns row `id`. Adding reuses
 * their old row at that branch when there is one (history stays together),
 * otherwise creates a new row; either way it gets the person's name, phone,
 * PIN and pay. Removing deactivates their row there (nothing is deleted).
 */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const gate = await requireAdmin().catch((e: unknown) => e as Response);
  if (gate instanceof Response) return gate;

  const { id } = await params;
  const { branchId, active } = await request.json() as { branchId?: string; active?: boolean };
  if (!branchId || typeof active !== "boolean") return NextResponse.json({ error: "branchId / active required" }, { status: 400 });

  const me = await prisma.staff.findUnique({ where: { id }, select: { id: true, phone: true } });
  if (!me) return NextResponse.json({ error: "ไม่พบพนักงาน" }, { status: 404 });
  if (personKeyOf(me) === me.id) {
    return NextResponse.json({ error: "ใส่เบอร์โทรของพนักงานก่อน — ใช้เบอร์เชื่อมทุกสาขาเป็นคนเดียวกัน" }, { status: 400 });
  }
  const branch = await prisma.branch.findFirst({ where: { id: branchId, isActive: true }, select: { id: true } });
  if (!branch) return NextResponse.json({ error: "ไม่พบสาขา" }, { status: 404 });

  const result = await prisma.$transaction(async tx => {
    const ids = await personRowIds(id, tx);
    const rows = await tx.staff.findMany({
      where: { id: { in: ids }, branchId },
      include: { _count: { select: { bookings: true } } },
    });

    if (!active) {
      const activeIds = rows.filter(r => r.isActive).map(r => r.id);
      const stillElsewhere = await tx.staff.count({ where: { id: { in: ids }, isActive: true, branchId: { not: branchId } } });
      if (stillElsewhere === 0) throw new Error("LAST");
      await tx.staff.updateMany({ where: { id: { in: activeIds } }, data: { isActive: false } });
      return { removed: activeIds.length };
    }

    if (rows.some(r => r.isActive)) return { added: 0 };
    const main = await mainRowOf(ids, tx);
    if (!main) throw new Error("NOMAIN");
    const shared = personFieldsOf(main);
    // Reuse the old row with the most history at this branch.
    const old = rows.sort((a, b) => b._count.bookings - a._count.bookings)[0];
    if (old) {
      await tx.staff.update({ where: { id: old.id }, data: { ...shared, isActive: true } });
      return { added: 1, reused: old.id };
    }
    const created = await tx.staff.create({
      data: { ...(shared as Prisma.StaffUncheckedCreateInput), branchId, isActive: true },
    });
    return { added: 1, created: created.id };
  }).catch((e: unknown) => (e instanceof Error && e.message === "LAST" ? "LAST" : Promise.reject(e)));

  if (result === "LAST") {
    return NextResponse.json({ error: "นี่คือสาขาสุดท้ายของคนนี้ — ถ้าลาออกให้กด 'ลบ' แทน" }, { status: 400 });
  }
  revalidateTag("staff", "max");
  return NextResponse.json({ ok: true, ...result });
}
