import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { BRANCH_ORDER } from "@/lib/branch-order";

export async function GET() {
  const branches = await prisma.branch.findMany({
    where: { isActive: true },
    orderBy: BRANCH_ORDER,
  });
  return NextResponse.json(branches);
}
