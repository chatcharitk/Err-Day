/** Turning what an AI says ("บางนา", "ช่างเอิร์น", "สระไดร์") into rows, or a clear refusal. */
import { prisma } from "@/lib/prisma";
import { BRANCH_ORDER } from "@/lib/branch-order";
import { branchShortName } from "@/lib/branch-display";
import { RETAIL_CATEGORY, SALE_ONLY_SKUS } from "@/lib/capacity";

/** A refusal the AI should read and act on; anything else thrown is a bug. */
export class ToolError extends Error {}

export interface BranchRow { id: string; name: string; openTime: string | null; closeTime: string | null }

export async function branches(): Promise<BranchRow[]> {
  const rows = await prisma.branch.findMany({ where: { isActive: true }, orderBy: BRANCH_ORDER, select: { id: true, name: true, openTime: true, closeTime: true } });
  return rows.map(b => ({ ...b, name: branchShortName(b.name) }));
}

const norm = (s: string) => s.toLowerCase().replace(/\s+/g, "");

export function pickBranch(list: BranchRow[], input: string): BranchRow {
  const q = norm(input).replace(/^สาขา(ที่)?/, "");
  const hit = list.find((b, i) => b.id === input || norm(b.id) === "branch-" + q || String(i + 1) === q || norm(b.name) === q)
    ?? (q.length >= 3 ? list.find(b => norm(b.name).includes(q)) : undefined);
  if (!hit) throw new ToolError(`ไม่รู้จักสาขา "${input}" — สาขาที่มี: ${list.map(b => `${b.name} (${b.id.replace("branch-", "")})`).join(", ")}`);
  return hit;
}

/** One row by id, exact name, or the only name containing the words. */
function pickNamed<T extends { id: string }>(rows: T[], input: string, name: (r: T) => string, what: string): T {
  const q = norm(input);
  const exact = rows.filter(r => r.id === input || norm(name(r)) === q);
  if (exact.length === 1) return exact[0];
  const near = exact.length ? exact : rows.filter(r => q && norm(name(r)).includes(q));
  if (near.length === 1) return near[0];
  if (near.length) throw new ToolError(`"${input}" ตรงกับ${what}หลายรายการ ให้เลือกด้วย id: ${near.slice(0, 15).map(r => `${name(r)} [${r.id}]`).join(", ")}`);
  throw new ToolError(`ไม่พบ${what} "${input}"${rows.length && rows.length <= 25 ? ` — มี: ${rows.map(name).join(", ")}` : ""}`);
}

export async function staffAt(branch: BranchRow, input: string) {
  const rows = await prisma.staff.findMany({ where: { branchId: branch.id, isActive: true }, orderBy: { name: "asc" }, select: { id: true, name: true } });
  return pickNamed(rows, input, s => s.name, `ช่างสาขา${branch.name}`);
}

export async function serviceAt(branch: BranchRow, input: string) {
  const rows = await prisma.branchService.findMany({
    where: { branchId: branch.id, isActive: true, serviceId: { notIn: SALE_ONLY_SKUS }, service: { isActive: true, category: { not: RETAIL_CATEGORY } } },
    select: { price: true, duration: true, service: { select: { id: true, name: true, nameTh: true, endsOn: true } } },
  });
  return pickNamed(rows.map(r => ({ id: r.service.id, name: r.service.nameTh || r.service.name, price: r.price, duration: r.duration, endsOn: r.service.endsOn })),
    input, s => s.name, `บริการสาขา${branch.name}`);
}

export async function addonsNamed(inputs: string[]) {
  if (!inputs.length) return [];
  const rows = await prisma.serviceAddon.findMany({ where: { isActive: true }, select: { id: true, nameTh: true, price: true, availableUntil: true } });
  return inputs.map(i => pickNamed(rows, i, a => a.nameTh, "บริการเสริม"));
}
