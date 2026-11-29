import { prisma } from "@/lib/prisma";
import { getCachedBranches } from "@/lib/branches-cache";
import { defaultBranchId } from "@/lib/utils";
import StaffList from "./StaffList";
import { personKeyOf } from "@/lib/staff-person";

export const revalidate = 30;

export default async function MobileStaffPage({
  searchParams,
}: {
  searchParams: Promise<{ branchId?: string }>;
}) {
  const { branchId } = await searchParams;
  const branches = await getCachedBranches();
  const activeBranchId = branchId ?? defaultBranchId(branches);

  // Today's date at 00:00 (local) — used to scope today's shifts
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const tomorrow = new Date(today); tomorrow.setDate(tomorrow.getDate() + 1);

  const staff = activeBranchId ? await prisma.staff.findMany({
    where:   { branchId: activeBranchId, isActive: true },
    orderBy: { name: "asc" },
    select: {
      id:    true,
      name:  true,
      phone: true,
      shifts: {
        where: { date: { gte: today, lt: tomorrow } },
        select: { id: true, date: true, startTime: true, endTime: true },
      },
    },
  }) : [];

  const data = staff.map(s => ({
    id:    s.id,
    name:  s.name,
    phone: s.phone,
    todayShifts: s.shifts.map(sh => ({ id: sh.id, startTime: sh.startTime, endTime: sh.endTime })),
  }));

  // People who work at another branch but not here yet (one entry per person) —
  // the add form offers them as one-tap "add to this branch".
  const here = new Set(staff.map(s => personKeyOf(s)));
  const elsewhere = activeBranchId ? await prisma.staff.findMany({
    where:   { isActive: true, branchId: { not: activeBranchId }, phone: { not: null } },
    orderBy: { name: "asc" },
    select:  { id: true, name: true, phone: true },
  }) : [];
  const seen = new Set<string>();
  const others = elsewhere.filter(s => {
    const k = personKeyOf(s);
    if (k === s.id || here.has(k) || seen.has(k)) return false;
    seen.add(k);
    return true;
  }).map(s => ({ id: s.id, name: s.name }));

  return <StaffList branches={branches} activeBranchId={activeBranchId} staff={data} others={others} />;
}
