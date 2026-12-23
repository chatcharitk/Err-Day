import { servicesOfferedWhere, serviceOfferedOn } from "@/lib/addon-availability";
import { addonsOfferedWhere } from "@/lib/addon-availability";
import { prisma } from "@/lib/prisma";
import { BRANCH_ORDER } from "@/lib/branch-order";
import { PLAN_PEOPLE } from "@/lib/plan-board";
import { defaultBranchId } from "@/lib/utils";
import NewBookingForm from "./NewBookingForm";

export const revalidate = 30;

function toLocalDateStr(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

export default async function NewBookingPage({
  searchParams,
}: {
  searchParams: Promise<{ branchId?: string; date?: string; time?: string; staffId?: string; people?: string; n?: string }>;
}) {
  const { branchId, date, time, staffId, people, n } = await searchParams;
  // A group from the planning board is booked one customer at a time: `n` of `people`,
  // with the chosen stylists (comma-separated) handed out in order.
  const of = Math.min(Math.max(Math.trunc(Number(people)) || 1, 1), PLAN_PEOPLE.length);
  const nth = Math.min(Math.max(Math.trunc(Number(n)) || 1, 1), of);
  const wantedStaff = staffId?.split(",")[nth - 1];

  const branches = await prisma.branch.findMany({
    where:   { isActive: true },
    orderBy: BRANCH_ORDER,
    select:  { id: true, name: true, openTime: true, closeTime: true },
  });

  const activeBranchId = branchId ?? defaultBranchId(branches);

  const branchServices = activeBranchId
    ? await prisma.branchService.findMany({
        where:   { branchId: activeBranchId, isActive: true, service: servicesOfferedWhere() },
        include: { service: true },
        orderBy: { service: { category: "asc" } },
      })
    : [];

  const [branchStaff, addons] = await Promise.all([
    activeBranchId
      ? prisma.staff.findMany({
          where:   { branchId: activeBranchId, isActive: true },
          orderBy: { name: "asc" },
          select:  { id: true, name: true },
        })
      : Promise.resolve([]),
    prisma.serviceAddon.findMany({
      where:   { isActive: true, ...addonsOfferedWhere() },
      orderBy: { nameTh: "asc" },
      select:  { id: true, nameTh: true, price: true },
    }),
  ]);

  return (
    <NewBookingForm
      key={nth}
      group={{ n: nth, of }}
      branches={branches}
      activeBranchId={activeBranchId}
      defaultDate={date ?? toLocalDateStr(new Date())}
      branchServices={branchServices.map((bs) => ({
        id:                    bs.serviceId,
        nameTh:                bs.service.nameTh,
        category:              bs.service.category,
        price:                 bs.price,
        duration:              bs.duration,
        memberPrice:           bs.service.memberPrice ?? null,
        memberDiscountPercent: bs.service.memberDiscountPercent ?? 0,
      }))}
      defaultTime={time ?? ""}
      defaultStaffId={branchStaff.find((s) => s.id === wantedStaff)?.id ?? ""}
      branchStaff={branchStaff}
      addons={addons}
    />
  );
}
