import { listGroups } from "@/lib/group-booking";
import { groupHandler, requireLine } from "@/lib/group-http";

/** GET: upcoming visits this LINE account booked for a group or a friend. */
export const GET = (request: Request) => groupHandler(async () => ({ groups: await listGroups((await requireLine(request)).userId) }));
