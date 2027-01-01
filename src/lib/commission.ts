import { prisma } from "@/lib/prisma";
import type { Prisma } from "@/generated/prisma/client";
import { jsonSnapshot } from "@/lib/finance-audit";
import {
  parseCommissionLines, percentCommission, saleLine, splitEqually, rescaleShares, swapService, totalOf,
  type CommissionLineInput,
} from "@/lib/commission-rules";

type DB = Prisma.TransactionClient;

export const COMMISSION_LINES = {
  orderBy: [{ sortOrder: "asc" as const }, { id: "asc" as const }],
  select: {
    label: true, serviceId: true, addonId: true, priceSatang: true, quantity: true, amountSatang: true, basis: true,
    shares: { select: { staffId: true, amountSatang: true }, orderBy: { id: "asc" as const } },
  },
};

const load = (id: string, db: DB = prisma) => db.booking.findUnique({
  where: { id },
  select: {
    id: true, branchId: true, staffId: true, date: true, status: true, serviceId: true, commissionSatang: true,
    service: { select: { name: true, nameTh: true, commissionSatang: true } },
    addons: { select: { addonId: true, addon: { select: { name: true, nameTh: true, commissionSatang: true } } } },
    cheers: {
      select: { id: true, serviceId: true, staffId: true, amountSatang: true, service: { select: { name: true, nameTh: true } } },
      orderBy: { createdAt: "asc" },
    },
    commissionLines: COMMISSION_LINES,
  },
});
type Loaded = NonNullable<Awaited<ReturnType<typeof load>>>;
const linesOf = (b: Loaded) => b.commissionLines as CommissionLineInput[];

/** What the booking's own service and add-ons earn at today's rates. */
function standardLines(b: Loaded): CommissionLineInput[] {
  return [
    saleLine({ name: b.service.nameTh || b.service.name, price: 0, qty: 1, serviceId: b.serviceId, rateSatang: b.service.commissionSatang }),
    ...b.addons.map(a => saleLine({ name: a.addon.nameTh || a.addon.name, price: 0, qty: 1, addonId: a.addonId, rateSatang: a.addon.commissionSatang })),
  ].filter((l): l is CommissionLineInput => !!l);
}
/** Someone typed this booking's commission by hand (it isn't the standard amount). */
function handSet(b: Loaded): boolean {
  if (b.commissionLines.length) return linesOf(b).some(l => l.basis === "MANUAL");
  return b.commissionSatang != null && b.commissionSatang !== totalOf(standardLines(b));
}

async function write(db: DB, bookingId: string, lines: CommissionLineInput[]) {
  await db.commissionLine.deleteMany({ where: { bookingId } });
  for (const [sortOrder, { shares, ...l }] of lines.entries()) {
    await db.commissionLine.create({ data: { ...l, bookingId, sortOrder, shares: { create: shares } } });
  }
  await db.booking.update({ where: { id: bookingId }, data: { commissionSatang: totalOf(lines) } });
}

/** Set when a hand-edited commission was left alone after the service changed. */
export interface CommissionKept { currentSatang: number; suggestedSatang: number; oldServiceId: string }

/** Apply a service change to the commission. `force` also replaces a hand-set amount. */
async function followService(db: DB, before: Loaded, oldServiceId: string, force: boolean): Promise<CommissionKept | null> {
  const b = (await load(before.id, db))!;
  const next = { serviceId: b.serviceId, label: b.service.nameTh || b.service.name, rateSatang: b.service.commissionSatang };
  const currentSatang = b.commissionLines.length ? totalOf(linesOf(b)) : b.commissionSatang ?? 0;
  if (b.commissionLines.length) {
    const { lines, blocked } = swapService(linesOf(b), oldServiceId, next, force);
    if (blocked) return { currentSatang, suggestedSatang: totalOf(lines), oldServiceId };
    await write(db, b.id, lines);
    return null;
  }
  const suggestedSatang = totalOf(standardLines(b));
  if (!force && handSet(before)) return suggestedSatang === currentSatang ? null : { currentSatang, suggestedSatang, oldServiceId };
  await db.booking.update({ where: { id: b.id }, data: { commissionSatang: suggestedSatang } });
  return null;
}

/**
 * Run a change to a booking and let its commission follow the new service or
 * add-ons. An amount someone typed by hand is kept and reported back in `kept`.
 */
export async function withCommission<T>(bookingId: string, change: () => Promise<T>): Promise<{ result: T; kept: CommissionKept | null }> {
  const before = await load(bookingId);
  const result = await change();
  const after = before && await load(bookingId);
  if (!before || !after) return { result, kept: null };
  if (before.serviceId !== after.serviceId) return { result, kept: await prisma.$transaction(tx => followService(tx, before, before.serviceId, false)) };
  // Add-ons only: hand-set amounts and a till's saved lines stay as they are.
  const ids = (b: Loaded) => b.addons.map(a => a.addonId).sort().join();
  if (ids(before) !== ids(after) && !after.commissionLines.length && !handSet(before)) {
    await prisma.booking.update({ where: { id: bookingId }, data: { commissionSatang: totalOf(standardLines(after)) } });
  }
  return { result, kept: null };
}

/** The owner said yes: replace the hand-set amount after a service change. */
export async function replaceHandSet(bookingId: string, oldServiceId: string, actor: string) {
  await prisma.$transaction(async (tx) => {
    const before = await load(bookingId, tx);
    if (!before) throw new Error("ไม่พบคิวนี้");
    await followService(tx, before, oldServiceId, true);
    await audit(tx, before, actor);
  });
}

async function audit(db: DB, before: Loaded, actor: string) {
  const after = (await load(before.id, db))!;
  const pick = (b: Loaded) => jsonSnapshot({ commissionSatang: b.commissionSatang, lines: b.commissionLines, cheers: b.cheers });
  await db.financeAudit.create({ data: { entity: "COMMISSION", recordId: before.id, action: "UPDATE", actor, before: pick(before), after: pick(after) } });
}

/** Everything the editor needs for one booking. */
export async function commissionView(bookingId: string) {
  const b = await load(bookingId);
  if (!b) return null;
  let lines = linesOf(b);
  if (!lines.length) {
    // What payroll pays today for a booking without lines (cheers are paid on their own).
    const own = Math.max(0, (b.commissionSatang ?? totalOf(standardLines(b))) - totalOf(b.cheers));
    const std = standardLines(b);
    lines = own === totalOf(std) ? std : own > 0
      ? [{ label: b.service.nameTh || b.service.name, serviceId: b.serviceId, addonId: null, priceSatang: 0, quantity: 1, amountSatang: own, basis: "MANUAL", shares: [] }]
      : [];
  }
  const inUse = [b.staffId, ...lines.flatMap(l => l.shares.map(s => s.staffId)), ...b.cheers.map(c => c.staffId)].filter((x): x is string => !!x);
  const [staff, services, addons, paid] = await Promise.all([
    prisma.staff.findMany({
      where: { OR: [{ branchId: b.branchId, isActive: true }, { id: { in: inUse } }] },
      select: { id: true, name: true }, orderBy: { name: "asc" },
    }),
    prisma.service.findMany({
      where: { isActive: true, OR: [{ commissionSatang: { gt: 0 } }, { cheerSatang: { gt: 0 } }] },
      select: { id: true, name: true, nameTh: true, commissionSatang: true, cheerSatang: true }, orderBy: [{ category: "asc" }, { nameTh: "asc" }],
    }),
    prisma.serviceAddon.findMany({
      where: { isActive: true, commissionSatang: { gt: 0 } },
      select: { id: true, name: true, nameTh: true, commissionSatang: true }, orderBy: { nameTh: "asc" },
    }),
    prisma.staffDailyPayout.findMany({
      where: { date: b.date, branchId: b.branchId, status: "PAID" }, select: { staffId: true },
    }),
  ]);
  return {
    lines, staff, primaryStaffId: b.staffId, paidStaffIds: paid.map(p => p.staffId),
    services: services.filter(s => s.commissionSatang > 0).map(s => ({ id: s.id, label: s.nameTh || s.name, rateSatang: s.commissionSatang })),
    addons: addons.map(a => ({ id: a.id, label: a.nameTh || a.name, rateSatang: a.commissionSatang })),
    /** ค่าเชียร์ (treatments): paid to one person, kept apart from the lines. */
    cheers: b.cheers.map(c => ({ id: c.id, serviceId: c.serviceId, staffId: c.staffId, amountSatang: c.amountSatang, label: c.service.nameTh || c.service.name })),
    cheerServices: services.filter(s => s.cheerSatang > 0).map(s => ({ id: s.id, label: s.nameTh || s.name, rateSatang: s.cheerSatang })),
  };
}

/** Save the editor's ค่าเชียร์: one person per treatment. New ones are paid at the service's rate, never a sent amount. */
async function saveCheers(db: DB, b: Loaded, input: unknown) {
  if (!Array.isArray(input) || input.length > 10) throw new Error("รายการค่าเชียร์ไม่ถูกต้อง");
  const list = input.map((raw) => {
    const c = (raw ?? {}) as Record<string, unknown>;
    if (typeof c.staffId !== "string" || !c.staffId) throw new Error("กรุณาเลือกคนที่ได้ค่าเชียร์");
    return { id: typeof c.id === "string" ? c.id : null, serviceId: String(c.serviceId ?? ""), staffId: c.staffId };
  });
  if (new Set(list.map(c => c.serviceId)).size !== list.length) throw new Error("ค่าเชียร์ของบริการเดียวกันลงได้คนเดียว");
  const gone = b.cheers.filter(c => !list.some(x => x.id === c.id));
  await db.bookingCheer.deleteMany({ where: { bookingId: b.id, id: { in: gone.map(c => c.id) } } });
  for (const c of list) {
    const old = b.cheers.find(x => x.id === c.id);
    if (old?.staffId === c.staffId) continue;
    if (!await db.staff.count({ where: { id: c.staffId, branchId: b.branchId, isActive: true } })) throw new Error("ไม่พบช่างในสาขานี้");
    if (old) { await db.bookingCheer.update({ where: { id: old.id }, data: { staffId: c.staffId } }); continue; }
    const service = await db.service.findFirst({ where: { id: c.serviceId, cheerSatang: { gt: 0 } }, select: { cheerSatang: true } });
    if (!service) throw new Error("บริการนี้ไม่มีค่าเชียร์");
    await db.bookingCheer.create({ data: { bookingId: b.id, staffId: c.staffId, serviceId: c.serviceId, quantity: 1, amountSatang: service.cheerSatang } });
  }
}

/** Save the editor's lines and, when sent, its ค่าเชียร์. */
export async function saveCommission(bookingId: string, input: unknown, actor: string, cheers?: unknown) {
  const parsed = parseCommissionLines(input);
  await prisma.$transaction(async (tx) => {
    const before = await load(bookingId, tx);
    if (!before) throw new Error("ไม่พบคิวนี้");
    const known = new Set(linesOf(before).flatMap(l => l.shares.map(s => s.staffId)).concat(before.staffId ?? []));
    const picked = [...new Set(parsed.flatMap(l => l.shares.map(s => s.staffId)))];
    const ok = await tx.staff.findMany({ where: { id: { in: picked }, branchId: before.branchId, isActive: true }, select: { id: true } });
    if (picked.some(id => !known.has(id) && !ok.some(s => s.id === id))) throw new Error("ไม่พบช่างในสาขานี้");
    const services = await tx.service.findMany({ where: { id: { in: parsed.flatMap(l => l.serviceId ?? []) } }, select: { id: true, commissionSatang: true } });
    const addons = await tx.serviceAddon.findMany({ where: { id: { in: parsed.flatMap(l => l.addonId ?? []) } }, select: { id: true, commissionSatang: true } });
    const lines = parsed.filter(l => l.amountSatang > 0).map((l): CommissionLineInput => {
      const rate = (services.find(s => s.id === l.serviceId) ?? addons.find(a => a.id === l.addonId))?.commissionSatang;
      const typed = !l.serviceId && !l.addonId;
      const basis = rate != null && l.amountSatang === rate * l.quantity ? "RATE"
        : typed && l.priceSatang > 0 && l.amountSatang === percentCommission(l.priceSatang) ? "PERCENT" : "MANUAL";
      // "All to the booking's stylist" is stored as no shares, so it follows a change of stylist.
      const shares = l.shares.length === 1 && l.shares[0].staffId === before.staffId ? [] : l.shares;
      return { ...l, basis, shares };
    });
    await write(tx, bookingId, lines);
    if (cheers !== undefined) await saveCheers(tx, before, cheers);
    await audit(tx, before, actor);
  });
}

interface SaleItem { name: string; price: number; qty?: number; branchServiceId?: string; addonId?: string; prepaid?: unknown; custom?: boolean }
/** Till picks: who did which row of `items` ([] = no commission for it). */
export interface SaleCommission { recalc?: boolean; picks?: { item: number; staffIds: string[] }[] }

/**
 * Commission of a finished sale, worked out from every row of its bill. Never
 * fails the sale: the money has already changed hands.
 */
export async function recordSaleCommission(bookingId: string, items: SaleItem[], input: unknown) {
  try {
    const opts = (input && typeof input === "object" ? input : {}) as SaleCommission;
    const picks = (Array.isArray(opts.picks) ? opts.picks : []).filter(p => p && Number.isInteger(p.item) && Array.isArray(p.staffIds));
    await prisma.$transaction(async (tx) => {
      const b = await load(bookingId, tx);
      if (!b) return;
      if (handSet(b) && opts.recalc !== true) return; // typed by hand before checkout
      const bs = await tx.branchService.findMany({
        where: { id: { in: items.flatMap(i => i.branchServiceId ?? []) } },
        select: { id: true, serviceId: true, service: { select: { commissionSatang: true } } },
      });
      const addons = await tx.serviceAddon.findMany({ where: { id: { in: items.flatMap(i => i.addonId ?? []) } }, select: { id: true, commissionSatang: true } });
      const staff = await tx.staff.findMany({ where: { id: { in: picks.flatMap(p => p.staffIds) }, branchId: b.branchId, isActive: true }, select: { id: true } });
      const old = linesOf(b);
      const lines = items.flatMap((i, idx) => {
        const svc = bs.find(r => r.id === i.branchServiceId);
        const addon = addons.find(a => a.id === i.addonId);
        // The booking's own service when it is no longer on the menu: sent by name only.
        const own = !svc && !addon && !i.custom && i.price > 0 && i.name === (b.service.nameTh || b.service.name);
        const line = saleLine({
          name: i.name, price: i.price, qty: Math.max(1, Math.min(100, Math.round(Number(i.qty) || 1))),
          serviceId: svc?.serviceId ?? (own ? b.serviceId : null), addonId: addon?.id,
          rateSatang: svc?.service.commissionSatang ?? addon?.commissionSatang ?? (own ? b.service.commissionSatang : 0),
          custom: i.custom === true && !svc && !addon, prepaid: !!i.prepaid,
        });
        if (!line) return [];
        const pick = picks.find(p => p.item === idx);
        if (pick) {
          if (pick.staffIds.length === 0) return [];
          const ids = [...new Set(pick.staffIds)].filter(id => staff.some(s => s.id === id));
          line.shares = ids.length === 1 && ids[0] === b.staffId ? [] : splitEqually(line.amountSatang, ids);
        } else {
          const was = old.find(l => l.serviceId === line.serviceId && l.addonId === line.addonId && (l.serviceId || l.addonId || l.label === line.label));
          if (was?.shares.length) line.shares = rescaleShares(was.shares, line.amountSatang);
        }
        return [line];
      });
      await write(tx, bookingId, lines);
    });
  } catch (e) {
    console.error("[commission] recording sale failed", bookingId, e);
  }
}

/** Finished work whose commission belongs to nobody yet (no stylist picked). */
export async function unassignedCommission(branchId: string, day: string) {
  const rows = await prisma.booking.findMany({
    where: {
      branchId, status: "COMPLETED", staffId: null,
      date: { gte: new Date(day + "T00:00:00Z"), lte: new Date(day + "T23:59:59.999Z") },
      commissionSatang: { gt: 0 },
    },
    select: { id: true, startTime: true, commissionSatang: true, customer: { select: { name: true } }, commissionLines: COMMISSION_LINES },
    orderBy: { startTime: "asc" },
  });
  return rows.flatMap(b => {
    const amountSatang = b.commissionLines.length
      ? totalOf(b.commissionLines.filter(l => l.shares.length === 0)) : b.commissionSatang ?? 0;
    return amountSatang > 0 ? [{ id: b.id, time: b.startTime, customer: b.customer.name, amountSatang }] : [];
  });
}

/** For the till: an amount someone typed by hand on this booking, which checkout keeps. */
export async function tillCommission(bookingId: string): Promise<{ handSetSatang: number | null }> {
  const b = await load(bookingId);
  return { handSetSatang: b && handSet(b) ? b.commissionSatang ?? totalOf(linesOf(b)) : null };
}
