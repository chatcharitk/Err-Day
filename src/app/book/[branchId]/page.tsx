import { servicesOfferedWhere, serviceOfferedOn } from "@/lib/addon-availability";
import { addonsOfferedWhere } from "@/lib/addon-availability";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/prisma";
import BookingEntry from "./BookingEntry";

// Branch hours, the service list/prices and add-ons are slow-changing reference
// data, so cache the page (ISR) — it's served from the edge with no cold start
// or DB round-trip on a cache hit. Live availability is fetched client-side
// from /api/availability, so cached HTML never shows stale slots.
export const revalidate = 3600;

// A dynamic [branchId] segment with no generateStaticParams renders
// dynamically on every request (even with `revalidate` set) — so list the
// branches to prerender them at build and turn this into a cached ISR page.
// There are only a couple of branches; new ones fall back to on-demand render.
export async function generateStaticParams() {
  const branches = await prisma.branch.findMany({
    where: { isActive: true },
    select: { id: true },
  });
  return branches.map((b) => ({ branchId: b.id }));
}

export default async function BookPage({ params }: { params: Promise<{ branchId: string }> }) {
  const { branchId } = await params;

  // Three independent reads — run them in parallel instead of as a waterfall.
  const [branch, branchServices, addons] = await Promise.all([
    prisma.branch.findUnique({
      where: { id: branchId, isActive: true },
    }),
    prisma.branchService.findMany({
      // Also require the parent Service to be active — a deactivated service
      // whose BranchService row was left active must not show to customers.
      // isPublic=false services are internal-only (staff book them from the admin
      // screens) and must never reach the customer booking flow.
      where: { branchId, isActive: true, service: { isActive: true, isPublic: true, ...servicesOfferedWhere() } },
      include: { service: true },
      orderBy: { service: { category: "asc" } },
    }),
    prisma.serviceAddon.findMany({
      // Already-ended add-ons are dropped here; ones with a future end date are
      // filtered per appointment date in the booking flow.
      where: { isActive: true, ...addonsOfferedWhere() },
      orderBy: { price: "asc" },
    }),
  ]);
  if (!branch) notFound();

  return <BookingEntry branch={branch} branchServices={branchServices} addons={addons} />;
}
