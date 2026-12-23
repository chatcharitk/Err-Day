import { prisma } from "@/lib/prisma";
import { BRANCH_ORDER } from "@/lib/branch-order";
import { Suspense } from "react";
import CustomerHub from "./CustomerHub";

// The branch list is reference data — cache the render (ISR) so the entry page
// is served from the edge instead of a cold dynamic render + DB hit per open.
export const revalidate = 3600;

/**
 * `/` — Unified customer hub for membership, booking history, booking entry,
 * and the daily hair fortune.
 */
export default async function HomePage() {
  const branches = await prisma.branch.findMany({
    where:   { isActive: true },                                  // only admin-active branches
    orderBy: BRANCH_ORDER,
    select:  { id: true, name: true, address: true, phone: true, bookingEnabled: true },
  });

  return (
    <Suspense fallback={<div className="hub-loading"><span /><p>กำลังเตรียมพื้นที่ของคุณ...</p></div>}>
      <CustomerHub branches={branches} />
    </Suspense>
  );
}
