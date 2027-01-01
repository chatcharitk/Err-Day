import { lookupFriend } from "@/lib/group-booking";
import { groupHandler, readBody, requireLine } from "@/lib/group-http";

/** POST { phone } → { found, nickname, member }. Signed in with LINE, limited per day. */
export const POST = (request: Request) => groupHandler(async () => {
  const line = await requireLine(request);
  const { phone, date } = await readBody(request);
  return lookupFriend(line.userId, phone, date);
});
