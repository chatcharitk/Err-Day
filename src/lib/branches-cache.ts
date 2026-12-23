import { unstable_cache } from "next/cache";
import { prisma } from "@/lib/prisma";
import { BRANCH_ORDER } from "@/lib/branch-order";
import { addonOfferedOn } from "@/lib/addon-availability";
import { bangkokTodayKey } from "@/lib/member-pricing";

/**
 * Cached lists of slow-changing reference data: branches, branch services,
 * branch staff, and addons. 5-minute revalidation. Tags allow targeted
 * invalidation when admin edits.
 */

export const getCachedBranches = unstable_cache(
  async () => {
    return prisma.branch.findMany({
      where:   { isActive: true },
      orderBy: BRANCH_ORDER,
      select:  { id: true, name: true },
    });
  },
  ["active-branches-slim-v2"],
  { revalidate: 3600, tags: ["branches"] },
);

export function getCachedBranchServices(branchId: string) {
  return unstable_cache(
    async () => {
      const rows = await prisma.branchService.findMany({
        // Require the parent Service to be active too — a deactivated service
        // whose BranchService row was left active must not leak into pickers.
        where:   { branchId, isActive: true, service: { isActive: true } },
        orderBy: { service: { category: "asc" } },
        select: {
          serviceId: true,
          price:     true,
          duration:  true,
          service:   { select: { nameTh: true, category: true, memberPrice: true, memberDiscountPercent: true } },
        },
      });
      return rows.map((bs) => ({
        id:                    bs.serviceId,
        nameTh:                bs.service.nameTh,
        category:              bs.service.category,
        price:                 bs.price,
        duration:              bs.duration,
        memberPrice:           bs.service.memberPrice,
        memberDiscountPercent: bs.service.memberDiscountPercent,
      }));
    },
    [`branch-services-${branchId}`],
    { revalidate: 3600, tags: ["services", `branch-services-${branchId}`] },
  )();
}

export function getCachedBranchStaff(branchId: string) {
  return unstable_cache(
    async () => {
      return prisma.staff.findMany({
        where:   { branchId, isActive: true },
        orderBy: { name: "asc" },
        select:  { id: true, name: true },
      });
    },
    [`branch-staff-${branchId}`],
    { revalidate: 3600, tags: ["staff", `branch-staff-${branchId}`] },
  )();
}

const getCachedAddonsRaw = unstable_cache(
  async () => {
    return prisma.serviceAddon.findMany({
      where:   { isActive: true },
      orderBy: { price: "asc" },
      select:  { id: true, nameTh: true, price: true, availableUntil: true },
    });
  },
  ["active-addons-slim-v2"],
  { revalidate: 3600, tags: ["addons"] },
);

/** Active add-ons still offered today. The date cut-off is applied after the
 *  1-hour cache so an expired add-on disappears at midnight, not an hour later. */
export async function getCachedAddons() {
  const today = bangkokTodayKey();
  return (await getCachedAddonsRaw()).filter((a) => addonOfferedOn(a, today));
}
