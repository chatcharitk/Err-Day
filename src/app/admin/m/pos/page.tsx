import { type MemberPricing } from "@/lib/member-scope";
import { servicesOfferedWhere, serviceOfferedOn } from "@/lib/addon-availability";
import { addonsOfferedWhere } from "@/lib/addon-availability";
import { prisma } from "@/lib/prisma";
import { tillCommission } from "@/lib/commission";
import { defaultBranchId } from "@/lib/utils";
import { getCachedBranches, getCachedBranchStaff } from "@/lib/branches-cache";
import { findActivePackages } from "@/lib/packages";
import { hasMemberPricingOnDate } from "@/lib/member-pricing";
import MobilePos from "./MobilePos";

export const dynamic = "force-dynamic";

export default async function MobilePosPage({
  searchParams,
}: {
  searchParams: Promise<{ branchId?: string; bookingId?: string }>;
}) {
  const { branchId, bookingId } = await searchParams;

  const branches = await getCachedBranches();

  // If continuing from a booking, load it for pre-fill
  let prefillBooking: {
    id:          string;
    branchId:    string;
    customer:    { id: string; name: string; phone: string };
    serviceId:   string;
    serviceName: string;
    totalPrice:  number;
    /** True if the customer has a currently valid membership — used to apply member pricing immediately. */
    isMember:    MemberPricing;
    /** Add-ons attached to the booking (snapshot prices at booking time). */
    addons:      { addonId: string; name: string; price: number }[];
    /** Booked with this coupon code — POS applies the coupon at checkout. */
    couponCode:  string | null;
    staffId:     string | null;
    commission:  { handSetSatang: number | null };
  } | null = null;

  if (bookingId) {
    const b = await prisma.booking.findUnique({
      where: { id: bookingId },
      include: {
        service: true,
        customer: {
          include: {
            membership: {
              select: { expiresAt: true, usagesUsed: true, usagesAllowed: true, pendingActivation: true },
            },
          },
        },
        addons: {
          include: { addon: { select: { id: true, nameTh: true } } },
        },
        couponCampaign: { select: { code: true } },
      },
    });
    if (b) {
      // Member pricing as of the booking's own date (not merely today).
      const isMember = await hasMemberPricingOnDate(prisma, b.customerId, b.date);
      prefillBooking = {
        id:          b.id,
        branchId:    b.branchId,
        customer:    { id: b.customer.id, name: b.customer.name, phone: b.customer.phone },
        serviceId:   b.serviceId,
        serviceName: b.service.nameTh || b.service.name,
        totalPrice:  b.totalPrice,
        isMember,
        addons:      b.addons.map(a => ({
          addonId: a.addonId,
          name:    a.addon.nameTh,
          price:   a.price,           // snapshot price already reflects any member discount
        })),
        couponCode:  b.couponCampaign?.code ?? null,
        staffId:     b.staffId,
        commission:  await tillCommission(b.id),
      };
    }
  }

  const activeBranchId = branchId ?? prefillBooking?.branchId ?? defaultBranchId(branches);

  // Preload active packages for the prefill customer so MobilePos can assign
  // redeemPackageId during the synchronous cart initializer (avoids the
  // useEffect race where the cart item has no redeemPackageId until packages load).
  type InitialPackage = {
    id: string; sku: string; nameTh: string; coversServiceIds: string[];
    expiresAt: string; usagesUsed: number; usageLimit: number; usagesLeft: number | null;
  };
  let initialActivePackages: InitialPackage[] = [];
  if (prefillBooking) {
    const pkgs = await findActivePackages(prefillBooking.customer.id);
    initialActivePackages = pkgs.map(p => ({
      id:               p.id,
      sku:              p.packageSku,
      nameTh:           p.spec.nameTh,
      coversServiceIds: p.spec.coversServiceIds,
      expiresAt:        p.expiresAt.toISOString(),
      usagesUsed:       p.usagesUsed,
      usageLimit:       p.usageLimit,
      usagesLeft:       p.usagesLeft,
    }));
  }

  const [branchServices, addons] = await Promise.all([
    activeBranchId
      ? prisma.branchService.findMany({
          where:   { branchId: activeBranchId, isActive: true, service: servicesOfferedWhere() },
          select: {
            id:        true,
            branchId:  true,
            serviceId: true,
            price:     true,
            duration:  true,
            isActive:  true,
            service: {
              select: {
                id:                    true,
                nameTh:                true,
                category:              true,
                memberPrice:           true,
                memberDiscountPercent: true,
                cheerSatang:           true,
                commissionSatang:      true,
              },
            },
          },
          orderBy: [{ service: { category: "asc" } }],
        })
      : Promise.resolve([]),
    prisma.serviceAddon.findMany({
      where:  { isActive: true, ...addonsOfferedWhere() },
      select: { id: true, nameTh: true, price: true, commissionSatang: true },
      orderBy: { price: "asc" },
    }),
  ]);

  return (
    <MobilePos
      branches={branches}
      activeBranchId={activeBranchId}
      branchServices={branchServices}
      addons={addons}
      prefillBooking={prefillBooking}
      initialActivePackages={initialActivePackages}
      staff={activeBranchId ? await getCachedBranchStaff(activeBranchId) : []}
    />
  );
}
