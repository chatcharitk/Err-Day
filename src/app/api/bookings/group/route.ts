import { after } from "next/server";
import { createGroup, quoteGroup } from "@/lib/group-booking";
import { groupHandler, readBody, requireLine } from "@/lib/group-http";
import { sendNewGroupNotifications } from "@/lib/notifications";

/** POST: book for several people or for a friend. `dryRun` returns the times and prices only. */
export const POST = (request: Request) => groupHandler(async () => {
  const line = await requireLine(request);
  const body = await readBody(request);
  if (body.dryRun === true) return quoteGroup(line, body);
  const group = await createGroup(line, body);
  if (group.created) after(() => sendNewGroupNotifications(group.id).catch((e) => console.error("[notify] new group failed", e)));
  return { id: group.id };
});
