import { servicesOfferedWhere } from "@/lib/addon-availability";
import { addonsOfferedWhere } from "@/lib/addon-availability";
import { prisma } from "@/lib/prisma";
import { tillCommission } from "@/lib/commission";
import { BRANCH_ORDER } from "@/lib/branch-order";
import { getCachedBranchStaff } from "@/lib/branches-cache";
import { defaultBranchId } from "@/lib/utils";
import PosTerminal from "./PosTerminal";

export const dynamic = "force-dynamic";

export default async function PosPage({
  searchParams,
}: {
  searchParams: Promise<{ branchId?: string; bookingId?: string; customerPhone?: string; customerName?: string; addSku?: string }>;
}) {
  const { branchId, bookingId, customerPhone, customerName, addSku } = await searchParams;

  const branches = await prisma.branch.findMany({
    where: { isActive: true },
    orderBy: BRANCH_ORDER,
  });

  // If redirected from a calendar booking, load it for pre-fill
  let prefillBooking: {
    id: string;
    branchId: string;
    customer: { id: string; name: string; phone: string };
    serviceId: string;
    serviceName: string;
    totalPrice: number;
    couponCode: string | null;
    staffId: string | null;
    commission: { handSetSatang: number | null };
  } | null = null;

  if (bookingId) {
    const b = await prisma.booking.findUnique({
      where: { id: bookingId },
      include: { customer: true, service: true, couponCampaign: { select: { code: true } } },
    });
    if (b) {
      prefillBooking = {
        id: b.id,
        branchId: b.branchId,
        customer: { id: b.customer.id, name: b.customer.name, phone: b.customer.phone },
        serviceId: b.serviceId,
        serviceName: b.service.nameTh || b.service.name,
        totalPrice: b.totalPrice,
        couponCode: b.couponCampaign?.code ?? null,
        staffId: b.staffId,
        commission: await tillCommission(b.id),
      };
    }
  }

  // Use the booking's branch if no explicit branchId was given
  const activeBranchId =
    branchId ?? prefillBooking?.branchId ?? defaultBranchId(branches);

  const [branchServices, addons] = await Promise.all([
    activeBranchId
      ? prisma.branchService.findMany({
          where: { branchId: activeBranchId, isActive: true, service: servicesOfferedWhere() },
          include: { service: true },
          orderBy: [{ service: { category: "asc" } }],
        })
      : Promise.resolve([]),
    prisma.serviceAddon.findMany({
      where: { isActive: true, ...addonsOfferedWhere() },
      orderBy: { price: "asc" },
    }),
  ]);

  // Pre-fill customer from ?customerPhone param (e.g. navigating from pending tab)
  let prefillCustomer: { id: string | null; name: string; phone: string } | null = null;
  if (customerPhone && !prefillBooking) {
    const c = await prisma.customer.findUnique({
      where: { phone: customerPhone },
      select: { id: true, name: true, phone: true },
    });
    prefillCustomer = c
      ? { id: c.id, name: c.name, phone: c.phone }
      : { id: null, name: customerName ?? "", phone: customerPhone };
  }

  return (
    <PosTerminal
      branches={branches}
      activeBranchId={activeBranchId}
      branchServices={branchServices}
      addons={addons}
      prefillBooking={prefillBooking}
      prefillCustomer={prefillCustomer}
      addSku={addSku ?? null}
      staff={activeBranchId ? await getCachedBranchStaff(activeBranchId) : []}
    />
  );
}
