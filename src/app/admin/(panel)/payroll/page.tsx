import { notFound } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { BRANCH_ORDER } from "@/lib/branch-order";
import { getCurrentAdmin } from "@/lib/admin-auth";
import { getCachedBranches } from "@/lib/branches-cache";
import { unassignedCommission } from "@/lib/commission";
import { computeBranchDailyPayout, bangkokTodayStr } from "@/lib/payroll";
import PayrollView from "./PayrollView";

// Live daily payout — always fresh.
export const dynamic = "force-dynamic";

export default async function PayrollPage({
  searchParams,
}: {
  searchParams: Promise<{ branchId?: string; date?: string }>;
}) {
  // Salary data — OWNER only. The (panel) layout authenticates; this enforces role.
  const me = await getCurrentAdmin();
  if (!me || me.role !== "OWNER") notFound();

  const { branchId, date } = await searchParams;
  const branches = await getCachedBranches();
  const activeBranchId = branchId && branches.some(b => b.id === branchId)
    ? branchId
    : (branches[0]?.id ?? "");
  const activeDate = date || bangkokTodayStr();

  const [unassigned, branchRows, staffConfig, services, addons] = await Promise.all([
    unassignedCommission(activeBranchId, activeDate),
    // Every branch, not just the one on screen: the daily report can be copied for all of them at once.
    Promise.all(branches.map(async b => ({ branchId: b.id, name: b.name, rows: await computeBranchDailyPayout(b.id, activeDate) }))),
    prisma.staff.findMany({
      where: { isActive: true },
      orderBy: [{ branch: BRANCH_ORDER }, { name: "asc" }],
      select: { id: true, name: true, branchId: true, payType: true, baseSatang: true, payCadence: true, otRateSatang: true, normalWorkMinutes: true },
    }),
    prisma.service.findMany({
      where: { isActive: true },
      orderBy: [{ category: "asc" }, { nameTh: "asc" }],
      select: { id: true, nameTh: true, name: true, category: true, commissionSatang: true, cheerSatang: true },
    }),
    prisma.serviceAddon.findMany({
      where: { isActive: true },
      orderBy: { price: "asc" },
      select: { id: true, nameTh: true, name: true, commissionSatang: true },
    }),
  ]);
  const rows = branchRows.find(b => b.branchId === activeBranchId)?.rows ?? [];

  return (
    <PayrollView
      branches={branches}
      activeBranchId={activeBranchId}
      activeDate={activeDate}
      todayStr={bangkokTodayStr()}
      rows={rows}
      branchRows={branchRows}
      unassigned={unassigned}
      staffConfig={staffConfig.map(s => ({
        id: s.id, name: s.name, branchId: s.branchId,
        payType: s.payType, baseSatang: s.baseSatang, payCadence: s.payCadence,
        otRateSatang: s.otRateSatang, normalWorkMinutes: s.normalWorkMinutes,
      }))}
      services={services.map(s => ({
        id: s.id, nameTh: s.nameTh || s.name, category: s.category, commissionSatang: s.commissionSatang, cheerSatang: s.cheerSatang,
      }))}
      addons={addons.map(a => ({ id: a.id, nameTh: a.nameTh || a.name, commissionSatang: a.commissionSatang }))}
    />
  );
}
