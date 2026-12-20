import { prisma } from "@/lib/prisma";

/**
 * The owner's on/off switch for AI reply drafts. Off unless switched on, so a
 * missing row never spends tokens. Chats arrive and can be answered either way.
 */
const KEY = "aiDrafts";

/**
 * `since` = when it was last switched. A draft older than that was written
 * before a pause: its wording and booking proposal are out of date, so the
 * screens don't offer it again.
 */
export async function aiDraftsState(): Promise<{ on: boolean; since: Date }> {
  const row = await prisma.appSetting.findUnique({ where: { key: KEY } });
  return { on: row?.value === "on", since: row?.updatedAt ?? new Date(0) };
}

export const aiDraftsOn = async () => (await aiDraftsState()).on;

export async function setAiDrafts(on: boolean, by: string): Promise<void> {
  const data = { value: on ? "on" : "off", updatedBy: by };
  await prisma.appSetting.upsert({ where: { key: KEY }, create: { key: KEY, ...data }, update: data });
}
