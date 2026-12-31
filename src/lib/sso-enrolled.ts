import { prisma } from "@/lib/prisma";
import type { Prisma } from "@/generated/prisma/client";
import type { SsoTyped } from "@/lib/sso";

/**
 * Social security master data per person: one AppSetting row per Staff row id,
 * present only when the owner switched it on. The value holds the fixed monthly
 * shares, if any; a share left out is worked out as 5% of the wage.
 */
const PREFIX = "sso:";
type Db = Prisma.TransactionClient | typeof prisma;

/** Staff row id → fixed shares, for the rows switched on. */
export async function ssoSettings(staffIds: string[], db: Db = prisma): Promise<Map<string, SsoTyped>> {
  const rows = await db.appSetting.findMany({ where: { key: { in: staffIds.map(id => PREFIX + id) } }, select: { key: true, value: true } });
  return new Map(rows.map(r => [r.key.slice(PREFIX.length), JSON.parse(r.value) as SsoTyped]));
}

/** A person's setting: null = not deducted. Any of their branch rows being on counts. */
export const ssoOf = (settings: Map<string, SsoTyped>, staffIds: string[]): SsoTyped | null =>
  settings.get(staffIds.find(id => settings.has(id)) ?? "") ?? null;

export async function setSso(staffIds: string[], setting: SsoTyped | null, actor: string, db: Db = prisma) {
  const keys = staffIds.map(id => PREFIX + id);
  await db.appSetting.deleteMany({ where: { key: { in: keys } } });
  if (setting) await db.appSetting.createMany({ data: keys.map(key => ({ key, value: JSON.stringify(setting), updatedBy: actor })) });
}
