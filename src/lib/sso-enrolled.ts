import { prisma } from "@/lib/prisma";
import type { Prisma } from "@/generated/prisma/client";
import type { SsoSetting } from "@/lib/sso";

/**
 * Social security master data per person: one AppSetting row per Staff row id,
 * present only when the owner switched it on. The value holds the
 * SsoSetting as JSON.
 */
const PREFIX = "sso:";
type Db = Prisma.TransactionClient | typeof prisma;

/** Staff row id → setting, for the rows switched on. */
export async function ssoSettings(staffIds: string[], db: Db = prisma): Promise<Map<string, SsoSetting>> {
  const rows = await db.appSetting.findMany({ where: { key: { in: staffIds.map(id => PREFIX + id) } }, select: { key: true, value: true } });
  return new Map(rows.map(r => [r.key.slice(PREFIX.length), JSON.parse(r.value) as SsoSetting]));
}

/** A person's setting: null = not deducted. Any of their branch rows being on counts. */
export const ssoOf = (settings: Map<string, SsoSetting>, staffIds: string[]): SsoSetting | null =>
  settings.get(staffIds.find(id => settings.has(id)) ?? "") ?? null;

export async function setSso(staffIds: string[], setting: SsoSetting | null, actor: string, db: Db = prisma) {
  const keys = staffIds.map(id => PREFIX + id);
  await db.appSetting.deleteMany({ where: { key: { in: keys } } });
  if (setting) await db.appSetting.createMany({ data: keys.map(key => ({ key, value: JSON.stringify(setting), updatedBy: actor })) });
}
