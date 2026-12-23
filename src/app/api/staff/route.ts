import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAdmin } from "@/lib/admin-auth";

/** GET /api/staff?branchId= — names only, for a signed-in admin. A staff row also
 *  holds phone, pay and PIN data, so never return the whole row. */
export async function GET(request: Request) {
  const gate = await requireAdmin().catch((e: unknown) => e as Response);
  if (gate instanceof Response) return gate;

  const { searchParams } = new URL(request.url);
  const branchId = searchParams.get("branchId");

  if (!branchId) {
    return NextResponse.json({ error: "branchId is required" }, { status: 400 });
  }

  const staff = await prisma.staff.findMany({
    where: { branchId, isActive: true },
    select: { id: true, branchId: true, name: true, avatarUrl: true },
    orderBy: { name: "asc" },
  });

  return NextResponse.json(staff);
}
