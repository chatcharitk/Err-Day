import { randomUUID } from "node:crypto";
import { prisma } from "@/lib/prisma";
import type { Prisma } from "@/generated/prisma/client";
import { addMinutes, evaluateCapacity, loadDaySnapshot, SALE_ONLY_SKUS, timeToMins, type DaySnapshot } from "@/lib/capacity";
import { addonOfferedOn, serviceOfferedOn } from "@/lib/addon-availability";
import { branchHoursOn } from "@/lib/branch-hours";
import { onlineStartTimes } from "@/lib/slots";
import { memberPriceApplies, type MemberPricing } from "@/lib/member-scope";
import { bangkokTodayKey, bangkokYmdOf, hasMemberPricingOnDate, serviceMemberRate } from "@/lib/member-pricing";
import { resolveServicePrice } from "@/lib/promotions";
import { maxGroupSize, personEnd, planGroup } from "@/lib/group-plan";
import { BOOKING_TERMS_VERSION } from "@/lib/terms";
import type { VerifiedLineProfile } from "@/lib/line-auth";

/**
 * Booking for several people, or for a friend. Every person gets an ordinary
 * Booking; a BookingGroup ties them to the person who booked. A friend's own
 * customer record is never changed by someone else's booking.
 */

type Db = Prisma.TransactionClient;

const LEAD_MINUTES = 30;
/** Friends' numbers one LINE user can look up per day. */
const LOOKUPS_PER_DAY = 30;

/** A problem to show the customer, in both languages. */
export class GroupError extends Error {
  constructor(public code: string, public th: string, public en: string, public status = 400) { super(code); }
}
export const taken = () => new GroupError("taken", "เวลานี้รับไม่ครบทุกคนแล้ว กรุณาเลือกเวลาอื่น", "That time no longer fits everyone. Please choose another.", 409);

export const phoneDigits = (v: unknown) => String(v ?? "").replace(/\D/g, "").replace(/^66(?=\d{9}$)/, "0");
/** Ways the same Thai mobile number is stored in older customer records. */
const phoneForms = (d: string) => {
  const [a, b, c] = [d.slice(0, 3), d.slice(3, 6), d.slice(6)];
  return [d, `${a}-${b}-${c}`, `${a}-${b}${c}`, `${a} ${b} ${c}`, `${a} ${b}${c}`, `+66${d.slice(1)}`];
};
const findByPhone = (db: Db, digits: string) => db.customer.findFirst({
  where: { phone: { in: phoneForms(digits) } },
  select: { id: true, name: true, nickname: true, phone: true, lineUserId: true },
  orderBy: { createdAt: "asc" },
});

const nowMinutes = () => { const d = new Date(Date.now() + 7 * 3600_000); return d.getUTCHours() * 60 + d.getUTCMinutes(); };
/** Minutes of the day before which nothing can start on `ymd` (past or too soon). */
const earliest = (ymd: string) => ymd < bangkokTodayKey() ? Infinity : ymd === bangkokTodayKey() ? nowMinutes() + LEAD_MINUTES : 0;
export const isYmd = (v: unknown): v is string => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v));

/** Same lock as single online bookings, so the two can't take the same slot. */
const lockDay = (tx: Db, branchId: string, ymd: string) =>
  tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`booking:${branchId}:${ymd}`})::int8)`;

/** Counts a lookup of `n` friends' numbers; refuses once the day's limit is reached. */
export async function countLookups(lineUserId: string, n: number) {
  if (n < 1) return;
  const day = bangkokTodayKey();
  const row = await prisma.friendLookup.upsert({
    where: { lineUserId_day: { lineUserId, day } },
    create: { lineUserId, day, count: n }, update: { count: { increment: n } }, select: { count: true },
  });
  if (row.count > LOOKUPS_PER_DAY) {
    throw new GroupError("lookup_limit", "ค้นหาเบอร์ครบจำนวนของวันนี้แล้ว จองต่อได้โดยเว้นเบอร์เพื่อนว่างไว้", "You've reached today's limit for phone lookups. You can still book by leaving your friend's number blank.", 429);
  }
}

/** What the booking page may learn from a friend's number: nickname and member price, nothing else. */
export async function lookupFriend(lineUserId: string, phone: unknown, ymd?: unknown) {
  const digits = phoneDigits(phone);
  if (!/^0\d{9}$/.test(digits)) return { found: false, nickname: null, member: false };
  await countLookups(lineUserId, 1);
  const c = await findByPhone(prisma, digits);
  if (!c) return { found: false, nickname: null, member: false };
  return { found: true, nickname: c.nickname, member: await hasMemberPricingOnDate(prisma, c.id, isYmd(ymd) ? ymd : bangkokTodayKey()) };
}

// ── Free times ───────────────────────────────────────────────────────────────

async function loadBranch(branchId: unknown) {
  const branch = await prisma.branch.findFirst({
    where: { id: String(branchId ?? ""), isActive: true },
    select: { id: true, name: true, openTime: true, closeTime: true, onlineCap: true },
  });
  if (!branch) throw new GroupError("branch", "ไม่พบสาขา", "Branch not found.", 404);
  return branch;
}

async function loadServices(branchId: string, ids: string[]) {
  const rows = await prisma.branchService.findMany({
    where: { branchId, isActive: true, serviceId: { in: ids, notIn: SALE_ONLY_SKUS }, service: { isActive: true, isPublic: true } },
    select: {
      serviceId: true, price: true, duration: true,
      service: { select: { name: true, nameTh: true, endsOn: true, advanceBookingRequired: true, memberPrice: true, memberDiscountPercent: true, commissionSatang: true } },
    },
  });
  const byId = new Map(rows.map((r) => [r.serviceId, r]));
  if (ids.some((id) => !byId.has(id))) throw new GroupError("service", "บริการที่เลือกไม่เปิดให้จองที่สาขานี้", "A chosen service isn't available at this branch.");
  return byId;
}

function freeTimes(snapshot: DaySnapshot, ymd: string, people: { duration: number; colour: boolean }[], hours: { open: string; close: string }) {
  const slots = onlineStartTimes(hours.open, hours.close), from = earliest(ymd);
  const plans: Record<string, string[]> = {};
  for (const t of slots) {
    if (timeToMins(t) < from) continue;
    const plan = planGroup(snapshot, t, people, hours.close);
    if (plan) plans[t] = plan;
  }
  return { slots, plans };
}

/** Start times that fit everyone, each with the time every person would start. */
export async function groupAvailability(branchId: unknown, ymd: unknown, serviceIds: unknown) {
  const ids = Array.isArray(serviceIds) ? serviceIds.map(String) : [];
  const branch = await loadBranch(branchId);
  if (!isYmd(ymd) || ids.length < 1 || ids.length > maxGroupSize(branch.onlineCap)) throw new GroupError("invalid", "ข้อมูลไม่ครบ", "Missing information.");
  const services = await loadServices(branch.id, ids);
  const snapshot = await loadDaySnapshot(branch.id, ymd);
  return freeTimes(snapshot, ymd, ids.map((id) => ({ duration: services.get(id)!.duration, colour: services.get(id)!.service.advanceBookingRequired })), branchHoursOn(branch, ymd));
}

// ── Quote and create ─────────────────────────────────────────────────────────

export interface GroupRequest {
  branchId?: unknown; date?: unknown; startTime?: unknown; attending?: unknown;
  people?: unknown; booker?: { name?: unknown; phone?: unknown }; termsAccepted?: unknown;
  /** What the customer saw on the last page; a booking that would differ is refused. */
  expectStarts?: unknown; expectTotal?: unknown;
}
export interface GroupQuote {
  people: { start: string; end: string; price: number; saved: number; member: boolean }[];
  total: number; saved: number;
}

const clean = (v: unknown, max = 60) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, max);

async function prepare(line: VerifiedLineProfile, req: GroupRequest) {
  const branch = await loadBranch(req.branchId);
  const attending = req.attending !== false;
  const ymd = req.date, startTime = String(req.startTime ?? "");
  const people = (Array.isArray(req.people) ? req.people : []).map((p: Record<string, unknown>, i) => ({
    isBooker: attending && i === 0,
    name: clean(p?.name), phone: phoneDigits(p?.phone), serviceId: String(p?.serviceId ?? ""),
    addonIds: [...new Set(Array.isArray(p?.addonIds) ? p.addonIds.map(String) : [])],
  }));
  if (!isYmd(ymd) || people.length < (attending ? 2 : 1)) throw new GroupError("invalid", "ข้อมูลไม่ครบ", "Missing information.");
  const max = maxGroupSize(branch.onlineCap);
  if (people.length > max) throw new GroupError("too_many", `สาขานี้จองพร้อมกันได้ไม่เกิน ${max} คน`, `This branch takes up to ${max} people at once.`);

  const hours = branchHoursOn(branch, ymd);
  if (!onlineStartTimes(hours.open, hours.close).includes(startTime) || timeToMins(startTime) < earliest(ymd)) throw taken();

  const services = await loadServices(branch.id, [...new Set(people.map((p) => p.serviceId))]);
  if ([...services.values()].some((s) => !serviceOfferedOn(s.service, ymd))) throw new GroupError("service", "บริการที่เลือกไม่เปิดให้นัดหมายในวันนั้น", "A chosen service isn't offered on that day.");
  const addonIds = [...new Set(people.flatMap((p) => p.addonIds))];
  const addons = new Map((await prisma.serviceAddon.findMany({
    where: { id: { in: addonIds }, isActive: true }, select: { id: true, price: true, commissionSatang: true, availableUntil: true },
  })).map((a) => [a.id, a]));
  if (addonIds.some((id) => !addons.has(id) || !addonOfferedOn(addons.get(id)!, ymd) || !GROUP_ADDON(id))) {
    throw new GroupError("addon", "บริการเสริมที่เลือกไม่เปิดให้จอง", "A chosen add-on isn't available.");
  }

  // Who is booking: the signed-in LINE account, never the number that was typed.
  const typedPhone = phoneDigits(req.booker?.phone), typedName = clean(req.booker?.name);
  const byLine = await prisma.customer.findUnique({ where: { lineUserId: line.userId }, select: { id: true, name: true, nickname: true, phone: true, lineUserId: true } });
  let booker = byLine;
  if (!booker) {
    if (!/^0\d{8,9}$/.test(typedPhone) || !typedName) throw new GroupError("booker", "กรุณากรอกชื่อและเบอร์โทรของผู้จอง", "Please enter your name and phone number.");
    booker = await findByPhone(prisma, typedPhone);
    if (booker?.lineUserId) throw new GroupError("phone_in_use", "เบอร์นี้ผูกกับ LINE อื่นอยู่ กรุณาติดต่อร้าน", "This number is linked to another LINE account. Please contact the salon.", 409);
  }
  const bookerPhone = booker ? phoneDigits(booker.phone) : typedPhone;

  // Friends: matched by number when there is one; their records are only read.
  const seen = new Set<string>([bookerPhone]);
  const who: Awaited<ReturnType<typeof findByPhone>>[] = [];
  for (const p of people) {
    if (p.isBooker) { who.push(booker); continue; }
    if (!p.name) throw new GroupError("name", "กรุณาใส่ชื่อเล่นของเพื่อนทุกคน", "Please enter a nickname for each friend.");
    if (!p.phone) { who.push(null); continue; }
    if (!/^0\d{8,9}$/.test(p.phone)) throw new GroupError("phone", `เบอร์โทรของ ${p.name} ไม่ครบ`, `${p.name}'s phone number is incomplete.`);
    if (seen.has(p.phone)) throw new GroupError("same_phone", "มีเบอร์โทรซ้ำกัน แต่ละคนต้องใช้เบอร์ของตัวเอง หรือเว้นว่างไว้", "Two people have the same number. Use each person's own number, or leave it blank.");
    seen.add(p.phone);
    who.push(await findByPhone(prisma, p.phone));
  }

  const lines = await Promise.all(people.map(async (p, i) => {
    const s = services.get(p.serviceId)!;
    const member = !!who[i] && await hasMemberPricingOnDate(prisma, who[i]!.id, ymd);
    const priceAs = (isMember: MemberPricing) => resolveServicePrice({
      serviceId: p.serviceId, appointmentDate: ymd, listPrice: s.price,
      memberPrice: serviceMemberRate({ price: s.price, ...s.service }), isMember,
    });
    const extras = p.addonIds.map((id) => addons.get(id)!);
    return {
      ...p, customer: who[i], member, service: s, extras,
      price: priceAs(member) + extras.reduce((n, a) => n + a.price, 0),
      saved: Math.max(0, priceAs(false) - priceAs(member)),
    };
  }));
  const timed = lines.map((l) => ({ duration: l.service.duration, colour: l.service.service.advanceBookingRequired }));
  const plan = (snapshot: DaySnapshot) => planGroup(snapshot, startTime, timed, hours.close);
  const endOf = (i: number, from: string) => personEnd(from, timed[i], hours.close);
  return { branch, ymd, startTime, attending, lines, booker, typedName, typedPhone, plan, endOf };
}

export async function quoteGroup(line: VerifiedLineProfile, req: GroupRequest): Promise<GroupQuote> {
  const friends = (Array.isArray(req.people) ? req.people : []).filter((p) => phoneDigits(p?.phone)).length;
  await countLookups(line.userId, friends);
  const { branch, ymd, lines, plan, endOf } = await prepare(line, req);
  const starts = plan(await loadDaySnapshot(branch.id, ymd));
  if (!starts) throw taken();
  return {
    people: lines.map((l, i) => ({ start: starts[i], end: endOf(i, starts[i]), price: l.price, saved: l.saved, member: memberPriceApplies(l.member, l.serviceId) })),
    total: lines.reduce((n, l) => n + l.price, 0), saved: lines.reduce((n, l) => n + l.saved, 0),
  };
}

export async function createGroup(line: VerifiedLineProfile, req: GroupRequest): Promise<{ id: string; created: boolean }> {
  if (req.termsAccepted !== true) throw new GroupError("terms", "กรุณายอมรับข้อตกลงการจองก่อนยืนยัน", "Please accept the booking terms.");
  const g = await prepare(line, req);
  const date = new Date(`${g.ymd}T12:00:00Z`);

  return prisma.$transaction(async (tx) => {
    await lockDay(tx, g.branch.id, g.ymd);

    // A second tap (or a resend after a dropped connection) gets the first booking back.
    if (g.booker) {
      const again = await tx.bookingGroup.findFirst({
        where: {
          bookerId: g.booker.id, createdAt: { gte: new Date(Date.now() - 2 * 60_000) },
          bookings: { some: { branchId: g.branch.id, date, startTime: g.startTime, status: { not: "CANCELLED" } } },
        }, select: { id: true },
      });
      if (again) return { id: again.id, created: false };
    }

    const starts = g.plan(await loadDaySnapshot(g.branch.id, g.ymd, undefined, tx));
    const total = g.lines.reduce((n, l) => n + l.price, 0);
    if (!starts || JSON.stringify(starts) !== JSON.stringify(req.expectStarts)) throw taken();
    if (total !== req.expectTotal) throw new GroupError("price_changed", "ราคามีการเปลี่ยนแปลง กรุณาตรวจสอบอีกครั้ง", "The price has changed. Please check it again.", 409);

    const lineInfo = {
      lineUserId: line.userId,
      ...(line.pictureUrl ? { pictureUrl: line.pictureUrl } : {}), ...(line.displayName ? { lineDisplayName: line.displayName } : {}),
    };
    const booker = !g.booker
      ? await tx.customer.create({ data: { name: g.typedName, phone: g.typedPhone, ...lineInfo } })
      : g.booker.lineUserId ? g.booker : await tx.customer.update({ where: { id: g.booker.id }, data: lineInfo });
    const bookerName = booker.nickname || booker.name;
    const group = await tx.bookingGroup.create({ data: { bookerId: booker.id, attending: g.attending } });

    for (const [i, l] of g.lines.entries()) {
      const customerId = l.isBooker ? booker.id : l.customer?.id ?? (await tx.customer.create({
        data: { name: l.name, nickname: l.name, phone: l.phone || `walkin-group-${randomUUID()}` }, select: { id: true },
      })).id;
      await tx.booking.create({
        data: {
          branchId: g.branch.id, serviceId: l.serviceId, customerId, date,
          startTime: starts[i], endTime: g.endOf(i, starts[i]), status: "PENDING",
          totalPrice: l.price,
          commissionSatang: l.service.service.commissionSatang + l.extras.reduce((n, a) => n + a.commissionSatang, 0),
          // Staff see this on every screen that shows the booking. No phone number here.
          internalNotes: g.attending ? `👥 กลุ่มคุณ${bookerName}` : `👥 คุณ${bookerName} จองให้`,
          termsAcceptedAt: new Date(), termsVersion: BOOKING_TERMS_VERSION,
          groupId: group.id, guestName: l.isBooker ? null : l.name,
          ...(l.extras.length ? { addons: { create: l.extras.map((a) => ({ addonId: a.id, price: a.price })) } } : {}),
        },
      });
    }
    return { id: group.id, created: true };
  }, { timeout: 20_000, maxWait: 10_000 });
}

/** Promo add-ons with their own day and service rules are sold in the single-person flow only. */
export const GROUP_ADDON = (id: string) => !id.startsWith("addon-pjoli-color");

// ── After booking ────────────────────────────────────────────────────────────

const OPEN = ["PENDING", "CONFIRMED"] as const;
const startsAt = (b: { date: Date; startTime: string }) => Date.parse(`${bangkokYmdOf(b.date)}T${b.startTime}:00+07:00`);

/** The booker's groups that still have someone coming, today or later. */
export async function listGroups(lineUserId: string) {
  const groups = await prisma.bookingGroup.findMany({
    where: { booker: { lineUserId }, bookings: { some: { status: { in: [...OPEN] }, date: { gte: new Date(`${bangkokTodayKey()}T00:00:00Z`) } } } },
    select: {
      id: true, attending: true, booker: { select: { name: true, nickname: true } },
      bookings: {
        where: { status: { in: [...OPEN] } }, orderBy: [{ startTime: "asc" }, { createdAt: "asc" }],
        select: {
          id: true, date: true, startTime: true, endTime: true, status: true, totalPrice: true, guestName: true,
          branch: { select: { name: true, phone: true } }, service: { select: { name: true, nameTh: true } },
          addons: { select: { addon: { select: { name: true, nameTh: true } } } },
        },
      },
    },
  });
  return groups.map((g) => ({
    id: g.id, branch: g.bookings[0].branch, date: bangkokYmdOf(g.bookings[0].date),
    people: g.bookings.map((b) => ({
      bookingId: b.id, name: b.guestName ?? (g.booker.nickname || g.booker.name), date: bangkokYmdOf(b.date), startTime: b.startTime, endTime: b.endTime,
      status: b.status, price: b.totalPrice, service: b.service, addons: b.addons.map((a) => a.addon),
    })),
  })).sort((a, b) => (a.date + a.people[0].startTime).localeCompare(b.date + b.people[0].startTime));
}

async function openGroup(groupId: string, lineUserId: string) {
  const g = await prisma.bookingGroup.findUnique({
    where: { id: groupId },
    select: {
      booker: { select: { lineUserId: true } },
      bookings: {
        where: { status: { in: [...OPEN] } }, orderBy: { createdAt: "asc" },
        select: {
          id: true, branchId: true, serviceId: true, customerId: true, staffId: true, date: true, startTime: true, endTime: true,
          totalPrice: true, paidAt: true, checkedInAt: true, couponCampaignId: true,
          service: { select: { advanceBookingRequired: true, endsOn: true, branches: { select: { branchId: true, duration: true } } } },
        },
      },
    },
  });
  if (!g || g.booker.lineUserId !== lineUserId) throw new GroupError("not_found", "ไม่พบการจอง", "Booking not found.", 404);
  if (g.bookings.length === 0) throw new GroupError("closed", "การจองนี้ยกเลิกหรือเสร็จสิ้นแล้ว", "This booking is already closed.", 409);
  return g.bookings;
}
type OpenBooking = Awaited<ReturnType<typeof openGroup>>[number];

/** Why the booker can't change these bookings online, or null. */
function locked(bookings: OpenBooking[]) {
  const call = (th: string, en: string) => new GroupError("contact", `${th} กรุณาติดต่อร้าน`, `${en} Please contact the salon.`, 409);
  if (bookings.some((b) => b.paidAt || b.checkedInAt)) return call("มีคนในกลุ่มที่ชำระเงินหรือเช็คอินแล้ว", "Someone in the group has already paid or arrived.");
  if (bookings.some((b) => startsAt(b) - Date.now() <= 30 * 60_000)) return call("เปลี่ยนออนไลน์ไม่ได้ภายใน 30 นาทีก่อนเวลานัด", "Online changes close 30 minutes before the appointment.");
  return null;
}
function movable(bookings: OpenBooking[]) {
  const why = locked(bookings);
  if (why) throw why;
  if (new Set(bookings.map((b) => b.branchId)).size > 1 || bookings.some((b) => b.couponCampaignId)) {
    throw new GroupError("contact", "การจองนี้ย้ายออนไลน์ไม่ได้ กรุณาติดต่อร้าน", "This booking can't be moved online. Please contact the salon.", 409);
  }
}
const planPeople = (bookings: OpenBooking[]) => bookings.map((b) => {
  const booked = timeToMins(b.endTime) - timeToMins(b.startTime), colour = b.service.advanceBookingRequired;
  // A late colour booking was cut short at closing: moved earlier, it needs its full length again.
  const full = colour ? b.service.branches.find((s) => s.branchId === b.branchId)?.duration ?? 0 : 0;
  return { duration: Math.max(booked, full), colour };
});
const without = (s: DaySnapshot, bookings: { id: string }[]): DaySnapshot => ({ ...s, bookings: s.bookings.filter((x) => !bookings.some((b) => b.id === x.id)) });

/** Times the whole group could move to on that day (its own places count as free). */
export async function groupMoveTimes(groupId: string, lineUserId: string, ymd: unknown) {
  if (!isYmd(ymd)) throw new GroupError("invalid", "ข้อมูลไม่ครบ", "Missing information.");
  const bookings = await openGroup(groupId, lineUserId);
  movable(bookings);
  const branch = await loadBranch(bookings[0].branchId);
  return freeTimes(without(await loadDaySnapshot(branch.id, ymd), bookings), ymd, planPeople(bookings), branchHoursOn(branch, ymd));
}

/** Saved price on a new day: only the promotion/member difference between the two days is applied. */
async function priceOnDay(db: Db, b: { branchId: string; serviceId: string; customerId: string; totalPrice: number; date: Date }, ymd: string) {
  const was = bangkokYmdOf(b.date);
  if (was === ymd) return b.totalPrice;
  const s = await db.branchService.findUnique({
    where: { branchId_serviceId: { branchId: b.branchId, serviceId: b.serviceId } },
    select: { price: true, service: { select: { memberPrice: true, memberDiscountPercent: true } } },
  });
  if (!s) return b.totalPrice;
  const on = async (day: string) => resolveServicePrice({
    serviceId: b.serviceId, appointmentDate: day, listPrice: s.price,
    memberPrice: serviceMemberRate({ price: s.price, ...s.service }), isMember: await hasMemberPricingOnDate(db, b.customerId, day),
  });
  return Math.max(0, b.totalPrice - await on(was) + await on(ymd));
}

/** The booker moves everyone who is still coming to one new day and time. */
export async function moveGroup(groupId: string, lineUserId: string, ymd: unknown, startTime: unknown): Promise<string> {
  if (!isYmd(ymd) || typeof startTime !== "string") throw new GroupError("invalid", "ข้อมูลไม่ครบ", "Missing information.");
  const bookings = await openGroup(groupId, lineUserId);
  movable(bookings);
  if (bookings.some((b) => !serviceOfferedOn(b.service, ymd))) throw new GroupError("service", "บริการที่จองไว้ไม่เปิดให้นัดหมายในวันนั้น", "A booked service isn't offered on that day.");
  const branch = await loadBranch(bookings[0].branchId), hours = branchHoursOn(branch, ymd);
  if (!onlineStartTimes(hours.open, hours.close).includes(startTime) || timeToMins(startTime) < earliest(ymd)) throw taken();

  await prisma.$transaction(async (tx) => {
    await lockDay(tx, branch.id, ymd);
    let snapshot = without(await loadDaySnapshot(branch.id, ymd, undefined, tx), bookings);
    const people = planPeople(bookings), starts = planGroup(snapshot, startTime, people, hours.close);
    if (!starts) throw taken();
    for (const [i, b] of bookings.entries()) {
      const end = personEnd(starts[i], people[i], hours.close);
      // The chosen stylist stays when free at the new time; otherwise the shop picks again.
      const staffId = b.staffId && evaluateCapacity(snapshot, starts[i], end, b.staffId).ok ? b.staffId : null;
      const done = await tx.booking.updateMany({
        where: { id: b.id, status: { in: [...OPEN] }, paidAt: null },
        data: { date: new Date(`${ymd}T12:00:00Z`), startTime: starts[i], endTime: end, staffId, totalPrice: await priceOnDay(tx, b, ymd) },
      });
      if (done.count !== 1) throw new GroupError("changed", "การจองมีการเปลี่ยนแปลง กรุณาลองใหม่", "This booking has changed. Please try again.", 409);
      snapshot = { ...snapshot, bookings: [...snapshot.bookings, { id: b.id, startTime: starts[i], endTime: end, staffId }] };
    }
  }, { timeout: 20_000, maxWait: 10_000 });
  return bookings[0].id;
}

/** The booker cancels one person, or everyone when no booking is named. Returns the ids cancelled. */
export async function cancelInGroup(groupId: string, lineUserId: string, bookingId: string | null): Promise<string[]> {
  const bookings = (await openGroup(groupId, lineUserId)).filter((b) => !bookingId || b.id === bookingId);
  if (bookings.length === 0) throw new GroupError("not_found", "ไม่พบการจอง", "Booking not found.", 404);
  const why = locked(bookings);
  if (why) throw why;
  const ids = bookings.map((b) => b.id);
  await prisma.booking.updateMany({ where: { id: { in: ids }, status: { in: [...OPEN] }, paidAt: null }, data: { status: "CANCELLED" } });
  return ids;
}

/** Others in the same visit that staff can move together with this booking. */
export const groupMates = (groupId: string, exceptId: string, date: Date) => prisma.booking.findMany({
  where: { groupId, date, id: { not: exceptId }, status: { in: [...OPEN] }, paidAt: null, couponCampaignId: null },
  select: { id: true, branchId: true, serviceId: true, customerId: true, date: true, startTime: true, endTime: true, totalPrice: true },
  orderBy: { startTime: "asc" },
});

/** Staff moved one person; the others follow by the same number of minutes, onto the same day. */
export async function shiftMates(mates: Awaited<ReturnType<typeof groupMates>>, minutes: number, ymd: string) {
  for (const m of mates) {
    if (minutes === 0 && bangkokYmdOf(m.date) === ymd) return;
    const from = timeToMins(m.startTime) + minutes, to = timeToMins(m.endTime) + minutes;
    if (from < 0 || to >= 24 * 60) continue;
    await prisma.booking.update({
      where: { id: m.id },
      data: { date: new Date(`${ymd}T12:00:00Z`), startTime: addMinutes(m.startTime, minutes), endTime: addMinutes(m.endTime, minutes), totalPrice: await priceOnDay(prisma, m, ymd) },
    });
  }
}
