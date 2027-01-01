import { groupAvailability } from "@/lib/group-booking";
import { groupHandler, readBody } from "@/lib/group-http";

/** POST { branchId, date, serviceIds } → { slots, plans: { "14:00": ["14:00", "14:15"] } } */
export const POST = (request: Request) => groupHandler(async () => {
  const { branchId, date, serviceIds } = await readBody(request);
  return groupAvailability(branchId, date, serviceIds);
});
