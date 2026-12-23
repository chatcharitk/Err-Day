import { prisma } from "@/lib/prisma";
import { BRANCH_ORDER } from "@/lib/branch-order";
import ShiftsManager from "./ShiftsManager";

export const revalidate = 30;

export default async function ShiftsPage() {
  const branches = await prisma.branch.findMany({
    where: { isActive: true },
    orderBy: BRANCH_ORDER,
    select: { id: true, name: true },
  });
  return <ShiftsManager branches={branches} />;
}
