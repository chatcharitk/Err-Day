import { after } from "next/server";
import { cancelInGroup, groupMoveTimes, moveGroup } from "@/lib/group-booking";
import { groupHandler, readBody, requireLine } from "@/lib/group-http";
import { sendGroupBookingNotice, sendGroupCancelled } from "@/lib/notifications";

type Ctx = { params: Promise<{ id: string }> };

/** GET ?date=YYYY-MM-DD: times the whole group could move to that day. */
export const GET = (request: Request, { params }: Ctx) => groupHandler(async () =>
  groupMoveTimes((await params).id, (await requireLine(request)).userId, new URL(request.url).searchParams.get("date")));

/** PATCH { date, startTime }: move everyone. */
export const PATCH = (request: Request, { params }: Ctx) => groupHandler(async () => {
  const line = await requireLine(request);
  const { date, startTime } = await readBody(request);
  const first = await moveGroup((await params).id, line.userId, date, startTime);
  after(() => sendGroupBookingNotice(first, "changed").catch((e) => console.error("[notify] group move failed", e)));
  return { ok: true };
});

/** DELETE ?bookingId=…: cancel one person; without it, everyone. */
export const DELETE = (request: Request, { params }: Ctx) => groupHandler(async () => {
  const line = await requireLine(request);
  const ids = await cancelInGroup((await params).id, line.userId, new URL(request.url).searchParams.get("bookingId"));
  after(() => sendGroupCancelled(ids).catch((e) => console.error("[notify] group cancel failed", e)));
  return { ok: true };
});
