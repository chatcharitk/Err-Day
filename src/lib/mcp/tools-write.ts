/**
 * What an AI app can change. Each tool goes through the same API handler the
 * admin screens use, so prices, capacity, LINE messages and audit rows behave
 * exactly the same. Not here on purpose: taking payment, refunds and receipts,
 * deleting records, pay, and free-form messages to customers.
 */
import * as z from "zod";
import { prisma } from "@/lib/prisma";
import { POST as createBooking } from "@/app/api/bookings/route";
import { PATCH as patchBooking } from "@/app/api/bookings/[id]/route";
import { POST as confirmDay } from "@/app/api/admin/bookings/confirm-day/route";
import { POST as createBlock } from "@/app/api/admin/branches/[id]/blocked-slots/route";
import { DELETE as deleteBlock } from "@/app/api/admin/blocked-slots/[slotId]/route";
import { POST as createShift } from "@/app/api/admin/staff/[id]/shifts/route";
import { DELETE as deleteShift } from "@/app/api/admin/staff/[id]/shifts/[shiftId]/route";
import { POST as createExpense } from "@/app/api/admin/expenses/route";
import { POST as stockAction } from "@/app/api/stock/route";
import { addonOfferedOn, serviceOfferedOn } from "@/lib/addon-availability";
import { addMinutes, SALE_ONLY_SKUS, timeToMins } from "@/lib/capacity";
import { customerLabel, tidyCustomerName } from "@/lib/customer-name";
import { findCustomerByPhone } from "@/lib/inbox-booking";
import { EXPENSE_CATEGORIES, PAYMENT_METHODS } from "@/lib/expenses";
import { hasMemberPricingOnDate, serviceMemberRate } from "@/lib/member-pricing";
import { type MemberPricing } from "@/lib/member-scope";
import { bangkokTodayStr } from "@/lib/payroll";
import { resolveServicePrice } from "@/lib/promotions";
import { HOME, stockLocations } from "@/lib/stock";
import { holdDay, mustFit } from "./fit";
import { addonsNamed, branches, pickBranch, serviceAt, staffAt, ToolError } from "./lookup";
import { BOOKING_SELECT, findBooking, withStaff } from "./tools-read";
import { baht, branchArg, hmArg, range, tool, ymd, ymdArg } from "./tool";

type Handler<P> = (request: Request, ctx: { params: Promise<P> }) => Promise<Response>;

/** Call one of our own API handlers and return its JSON, or its error message as a refusal. */
async function call<P extends Record<string, string>>(handler: Handler<P> | ((request: Request) => Promise<Response>), method: string, params: P, body?: unknown) {
  const request = new Request("http://internal/ai", {
    method, ...(body === undefined ? {} : { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }),
  });
  const res = await (handler as Handler<P>)(request, { params: Promise.resolve(params) });
  const data = await res.json().catch(() => null) as Record<string, unknown> | null;
  if (!res.ok) throw new ToolError(typeof data?.error === "string" ? data.error : `ทำไม่สำเร็จ (${res.status})`);
  return data ?? {};
}

const none = {};
const OVERBOOK = "Only after the owner has said to squeeze the booking in even though nobody is free";

/** "081-234-5678", "+66 81…" → "0812345678". */
function cleanPhone(raw: string) {
  const p = raw.replace(/\D/g, "").replace(/^66(?=\d{8,9}$)/, "0");
  if (!/^0\d{8,9}$/.test(p)) throw new ToolError(`เบอร์โทร "${raw}" ไม่ถูกต้อง`);
  return p;
}

/**
 * Prices follow the appointment day (promotions, membership). The new total for
 * a booking moved to `day`, or null to leave it: unchanged, or a special price.
 */
async function priceAfterMove(row: Awaited<ReturnType<typeof findBooking>>["row"], day: string): Promise<number | null> {
  const [bs, wasMember, isMember] = await Promise.all([
    prisma.branchService.findUnique({
      where: { branchId_serviceId: { branchId: row.branchId, serviceId: row.serviceId } },
      select: { price: true, service: { select: { memberPrice: true, memberDiscountPercent: true } } },
    }),
    hasMemberPricingOnDate(prisma, row.customerId, row.date), hasMemberPricingOnDate(prisma, row.customerId, day),
  ]);
  if (!bs) return null;
  const extras = row.addons.reduce((v, a) => v + a.price, 0);
  const on = (appointmentDate: string, member: MemberPricing) => extras + resolveServicePrice({
    serviceId: row.serviceId, appointmentDate, listPrice: bs.price, memberPrice: serviceMemberRate({ price: bs.price, ...bs.service }), isMember: member,
  });
  const next = on(day, isMember);
  return on(ymd(row.date), wasMember) === row.totalPrice && next !== row.totalPrice ? next : null;
}

const addNote = (old: string | null, note: string) => [old, note.trim()].filter(Boolean).join("\n");

export const WRITE_TOOLS = [
  tool({
    name: "create_booking",
    title: "ลงคิวจอง",
    description: "Book an appointment (saved as confirmed). SENDS LINE to the customer (if connected) and the owners; the branch group gets the new list only when it is for today. The stylist is not messaged. Give customer_id for a known customer (search first), or name + phone for a new one, or walk_in (with a name if there is one) for someone without a phone number. The price is worked out by the system, member price and promotions included. Check find_free_slots first.",
    input: z.object({
      branch: branchArg, service: z.string().min(1).max(120).describe("Service name or service_id"),
      date: ymdArg, start_time: hmArg,
      duration_min: z.number().int().min(15).max(480).optional().describe("Only if different from the service's own length"),
      customer_id: z.string().max(60).optional(),
      customer_name: z.string().trim().max(100).optional(), nickname: z.string().trim().max(60).optional(), phone: z.string().max(20).optional(),
      walk_in: z.boolean().optional(),
      staff: z.string().max(60).optional().describe("Stylist name or id. Leave out if the customer did not ask for anyone"),
      addons: z.array(z.string().max(120)).max(10).optional().describe("Add-on names or ids"),
      price_baht: z.number().min(0).max(1_000_000).optional().describe("Only for a special price the owner names; cannot be above the normal price. 0 = free"),
      internal_note: z.string().max(1000).optional().describe("Seen by staff only"),
      allow_overbook: z.boolean().optional().describe(OVERBOOK),
      same_as_existing_ok: z.boolean().optional().describe("Only after the owner has said the same customer needs a second seat at the same time"),
    }),
    write: { sendsLine: true },
    async run(a) {
      const branch = pickBranch(await branches(), a.branch);
      const [service, staff, addons] = await Promise.all([serviceAt(branch, a.service), a.staff ? staffAt(branch, a.staff) : null, addonsNamed(a.addons ?? [])]);
      if (!serviceOfferedOn(service, a.date)) throw new ToolError(`${service.name} ไม่เปิดให้บริการวันที่ ${a.date}`);
      const late = addons.find(x => !addonOfferedOn(x, a.date));
      if (late) throw new ToolError(`${late.nameTh} ไม่เปิดให้บริการวันที่ ${a.date}`);

      // A known customer keeps the name on file, whatever spelling came in.
      const typed = a.customer_name || a.nickname, tidy = typed ? tidyCustomerName(typed, a.nickname ?? null) : null;
      const typedName = tidy ? { name: tidy.name, nickname: tidy.nickname ?? tidy.name.split(/\s+/)[0] } : null;
      const phone = a.phone && !a.customer_id ? cleanPhone(a.phone) : null;
      const known = a.customer_id ? await prisma.customer.findUnique({ where: { id: a.customer_id }, select: { id: true, name: true, nickname: true, phone: true } })
        : phone ? await findCustomerByPhone(phone) : null;
      if (a.customer_id && !known) throw new ToolError("ไม่พบลูกค้าคนนี้ ใช้ search_customers หาก่อน");
      if (phone && !known && !typedName) throw new ToolError("ลูกค้าใหม่ ต้องมีชื่อด้วย");
      if (!known && !phone && !a.walk_in) throw new ToolError("ต้องมี customer_id หรือชื่อกับเบอร์โทร (ถ้าไม่มีเบอร์ ส่ง walk_in พร้อมชื่อถ้ามี)");
      const who = known ? { name: known.name, nickname: known.nickname ?? undefined, phone: known.phone }
        : { ...typedName, ...(phone ? { phone } : {}) };

      const endTime = addMinutes(a.start_time, a.duration_min ?? service.duration);
      return holdDay(branch.id, a.date, async () => {
        const twin = known && !a.same_as_existing_ok ? await prisma.booking.findFirst({
          where: { customerId: known.id, branchId: branch.id, date: range(a.date, a.date), startTime: a.start_time, serviceId: service.id, status: { in: ["PENDING", "CONFIRMED"] } }, select: { id: true },
        }) : null;
        if (twin) return { already_booked: true, message: "มีคิวนี้อยู่แล้ว ไม่ได้ลงซ้ำ ถ้าเจ้าของยืนยันว่าเป็นอีกที่นั่งหนึ่ง ให้ส่ง same_as_existing_ok", booking: (await findBooking(twin.id)).view };
        await mustFit(branch, a.date, a.start_time, endTime, staff?.id ?? null, a.allow_overbook);
        const saved = await call(createBooking, "POST", none, {
          branchId: branch.id, serviceId: service.id, staffId: staff?.id ?? null, date: a.date, startTime: a.start_time, endTime,
          // The route caps this at the real price for that customer and day.
          totalPrice: a.price_baht === undefined ? 1_000_000_000 : Math.round(a.price_baht * 100),
          ...who, isWalkin: !known && !phone, addonIds: addons.map(x => x.id),
          internalNotes: a.internal_note ?? "", skipConflictCheck: true, status: "CONFIRMED",
        });
        return { saved: true, booking: (await findBooking(String(saved.id))).view };
      });
    },
  }),

  tool({
    name: "update_booking",
    title: "แก้คิวจอง",
    description: "Move an open appointment to another day or time, change the stylist, add a staff-only note, confirm it, or mark a no-show. SENDS LINE to the customer when the day or start time changes or when a waiting booking is confirmed; the branch group gets the new list when it is for today. Moving to another day also updates the price to that day's promotion or member price, unless the booking has a special price.",
    input: z.object({
      booking_id: z.string().max(60),
      date: ymdArg.optional(), start_time: hmArg.optional(),
      duration_min: z.number().int().min(15).max(480).optional(),
      staff: z.string().max(60).optional().describe('Stylist name or id; "none" = no particular stylist'),
      status: z.enum(["CONFIRMED", "NO_SHOW"]).optional(),
      add_internal_note: z.string().trim().max(1000).optional().describe("Added under the notes already there"),
      allow_overbook: z.boolean().optional().describe(OVERBOOK),
    }),
    write: { destructive: true, sendsLine: true },
    async run(a) {
      const [{ row }, list] = await Promise.all([findBooking(a.booking_id), branches()]);
      if (SALE_ONLY_SKUS.includes(row.serviceId)) throw new ToolError("รายการนี้เป็นการขาย ไม่ใช่คิวจอง");
      const branch = list.find(b => b.id === row.branchId);
      if (!branch) throw new ToolError("สาขาของคิวนี้ปิดอยู่");
      const open = (row.status === "PENDING" || row.status === "CONFIRMED") && !row.paidAt;
      if (!open && (a.date || a.start_time || a.duration_min || a.staff || a.status)) throw new ToolError("คิวนี้จบ ยกเลิก หรือคิดเงินแล้ว แก้ผ่าน AI ไม่ได้");

      const staffId = a.staff === undefined ? undefined : a.staff.trim().toLowerCase() === "none" ? null : (await staffAt(branch, a.staff)).id;
      const date = a.date ?? ymd(row.date), startTime = a.start_time ?? row.startTime;
      const endTime = addMinutes(startTime, a.duration_min ?? timeToMins(row.endTime) - timeToMins(row.startTime));
      const moved = date !== ymd(row.date) || startTime !== row.startTime || endTime !== row.endTime;
      const newDay = date !== ymd(row.date), today = bangkokTodayStr();
      if (a.status === "CONFIRMED" && date < today) throw new ToolError("คิวนี้ผ่านไปแล้ว ยืนยันไม่ได้");
      if (a.status === "NO_SHOW" && date > today) throw new ToolError("ยังไม่ถึงวันนัด ทำเครื่องหมายไม่มาไม่ได้");
      if (newDay && !serviceOfferedOn(row.service, date)) throw new ToolError(`${row.service.nameTh} ไม่เปิดให้บริการวันที่ ${date}`);
      const late = newDay ? row.addons.find(x => !addonOfferedOn(x.addon, date)) : undefined;
      if (late) throw new ToolError(`${late.addon.nameTh} ไม่เปิดให้บริการวันที่ ${date}`);
      const price = newDay ? await priceAfterMove(row, date) : null;
      const change = {
        ...(newDay ? { date } : {}), ...(price === null ? {} : { totalPrice: price }),
        ...(startTime !== row.startTime || endTime !== row.endTime ? { startTime, endTime } : {}),
        ...(staffId !== undefined && staffId !== row.staffId ? { staffId } : {}),
        ...(a.status && a.status !== row.status ? { status: a.status } : {}),
        ...(a.add_internal_note ? { internalNotes: addNote(row.internalNotes, a.add_internal_note) } : {}),
      };
      if (!Object.keys(change).length) return { saved: false, message: "ไม่มีอะไรเปลี่ยน", booking: (await findBooking(row.id)).view };
      const save = () => call(patchBooking, "PATCH", { id: row.id }, change);
      if (moved || (staffId && staffId !== row.staffId)) {
        await holdDay(branch.id, date, async () => {
          await mustFit(branch, date, startTime, endTime, staffId === undefined ? row.staffId : staffId, a.allow_overbook, row.id);
          await save();
        });
      } else await save();
      return { saved: true, ...(price === null ? {} : { price_was_baht: baht(row.totalPrice) }), booking: (await findBooking(row.id)).view };
    },
  }),

  tool({
    name: "cancel_booking",
    title: "ยกเลิกคิว",
    description: "Cancel an open appointment of today or later. SENDS LINE to the customer (if connected). The stylist is not messaged. A paid, finished or past booking cannot be cancelled here.",
    input: z.object({ booking_id: z.string().max(60), reason: z.string().trim().max(300).optional().describe("Kept in the staff-only note") }),
    write: { destructive: true, sendsLine: true },
    async run(a) {
      const { row, view } = await findBooking(a.booking_id);
      if (row.status === "CANCELLED") return { saved: false, message: "คิวนี้ยกเลิกไปแล้ว", booking: view };
      if (row.paidAt || row.status === "COMPLETED") throw new ToolError("คิวนี้คิดเงินหรือเสร็จแล้ว ต้องยกเลิกในแอป");
      if (row.status === "NO_SHOW" || ymd(row.date) < bangkokTodayStr()) throw new ToolError("คิวนี้ผ่านไปแล้ว ยกเลิกไม่ได้ ถ้าลูกค้าไม่มา ให้ใช้ update_booking สถานะ NO_SHOW");
      await call(patchBooking, "PATCH", { id: row.id }, { status: "CANCELLED", ...(a.reason ? { internalNotes: addNote(row.internalNotes, `ยกเลิก: ${a.reason}`) } : {}) });
      return { saved: true, booking: (await findBooking(row.id)).view };
    },
  }),

  tool({
    name: "confirm_day",
    title: "ยืนยันคิวทั้งวัน",
    description: "Confirm every waiting appointment of one branch on one day. SENDS LINE to each of those customers.",
    input: z.object({ branch: branchArg, date: ymdArg }),
    write: { sendsLine: true },
    async run(a) {
      const branch = pickBranch(await branches(), a.branch);
      if (a.date < bangkokTodayStr()) throw new ToolError("เป็นวันที่ผ่านไปแล้ว ยืนยันไม่ได้");
      const r = await call(confirmDay, "POST", none, { branchId: branch.id, date: a.date });
      return { branch: branch.name, date: a.date, confirmed: r.confirmed };
    },
  }),

  tool({
    name: "block_time",
    title: "ปิดช่วงเวลา",
    description: "Stop bookings during part of a day, for one stylist or the whole branch. Existing appointments stay as they are.",
    input: z.object({
      branch: branchArg, date: ymdArg, start_time: hmArg, end_time: hmArg,
      staff: z.string().max(60).optional().describe("Leave out to close the whole branch"), reason: z.string().trim().max(200).optional(),
    }),
    write: {},
    async run(a) {
      const branch = pickBranch(await branches(), a.branch), staff = a.staff ? await staffAt(branch, a.staff) : null;
      const what = { branchId: branch.id, staffId: staff?.id ?? null, date: a.date, startTime: a.start_time, endTime: a.end_time };
      const [twin, during] = await Promise.all([
        prisma.blockedSlot.findFirst({ where: what, select: { id: true } }),
        prisma.booking.findMany({
          where: { branchId: branch.id, date: range(a.date, a.date), status: { in: ["PENDING", "CONFIRMED"] }, startTime: { lt: a.end_time }, endTime: { gt: a.start_time }, ...(staff ? withStaff({ id: staff.id }) : {}) },
          orderBy: { startTime: "asc" }, select: BOOKING_SELECT,
        }),
      ]);
      const blockId = twin?.id ?? ((await call(createBlock, "POST", { id: branch.id }, { ...what, reason: a.reason })).slot as { id: string }).id;
      return {
        saved: !twin, block_id: blockId, branch: branch.name, who: staff?.name ?? "ทั้งสาขา", date: a.date, time: `${a.start_time}–${a.end_time}`,
        appointments_already_in_that_time: during.map(b => ({ booking_id: b.id, time: b.startTime, customer: customerLabel(b.customer) })),
      };
    },
  }),

  tool({
    name: "unblock_time",
    title: "เปิดช่วงเวลาที่ปิดไว้",
    description: "Remove one blocked time (block_id from list_shifts), so bookings are possible again.",
    input: z.object({ block_id: z.string().max(60) }),
    write: { destructive: true },
    async run(a) {
      const b = await prisma.blockedSlot.findUnique({ where: { id: a.block_id }, include: { staff: { select: { name: true } } } });
      if (!b) throw new ToolError("ไม่พบช่วงที่ปิดไว้นี้ อาจเปิดไปแล้ว");
      await call(deleteBlock, "DELETE", { slotId: b.id });
      return { saved: true, who: b.staff?.name ?? "ทั้งสาขา", date: b.date, time: `${b.startTime}–${b.endTime}` };
    },
  }),

  tool({
    name: "set_shift",
    title: "ลงตารางงาน",
    description: "Put a staff member on shift at a branch on one day. Any shift that day at that branch overlapping these hours is replaced. Staff see it in their app.",
    input: z.object({ branch: branchArg, staff: z.string().min(1).max(60), date: ymdArg, start_time: hmArg, end_time: hmArg }),
    write: { destructive: true },
    async run(a) {
      const branch = pickBranch(await branches(), a.branch), staff = await staffAt(branch, a.staff);
      await call(createShift, "POST", { id: staff.id }, { date: a.date, startTime: a.start_time, endTime: a.end_time });
      const now = await prisma.staffShift.findMany({ where: { staffId: staff.id, date: range(a.date, a.date) }, orderBy: { startTime: "asc" } });
      return { saved: true, branch: branch.name, staff: staff.name, date: a.date, shifts: now.map(s => `${s.startTime}–${s.endTime}`) };
    },
  }),

  tool({
    name: "remove_shift",
    title: "ลบกะ (ให้หยุด)",
    description: "Take a staff member off the roster of a branch for one day. Their appointments that day stay and are listed so they can be moved.",
    input: z.object({ branch: branchArg, staff: z.string().min(1).max(60), date: ymdArg }),
    write: { destructive: true },
    async run(a) {
      const branch = pickBranch(await branches(), a.branch), staff = await staffAt(branch, a.staff);
      const [shifts, left] = await Promise.all([
        prisma.staffShift.findMany({ where: { staffId: staff.id, date: range(a.date, a.date) }, select: { id: true, startTime: true, endTime: true } }),
        prisma.booking.findMany({ where: { ...withStaff({ id: staff.id }), date: range(a.date, a.date), status: { in: ["PENDING", "CONFIRMED"] } }, orderBy: { startTime: "asc" }, select: BOOKING_SELECT }),
      ]);
      if (!shifts.length) return { saved: false, message: `${staff.name} ไม่มีกะที่สาขา${branch.name}วันนั้นอยู่แล้ว` };
      for (const s of shifts) await call(deleteShift, "DELETE", { id: staff.id, shiftId: s.id });
      return {
        saved: true, branch: branch.name, staff: staff.name, date: a.date, removed: shifts.map(s => `${s.startTime}–${s.endTime}`),
        appointments_still_with_them: left.map(b => ({ booking_id: b.id, time: b.startTime, customer: customerLabel(b.customer) })),
      };
    },
  }),

  tool({
    name: "add_expense",
    title: "บันทึกรายจ่าย",
    description: `Record one expense already paid or due. Categories: ${EXPENSE_CATEGORIES.filter(c => !["salary", "commission_bonus", "labor", "supplies", "utilities"].includes(c.value)).map(c => `${c.value} = ${c.label}`).join("; ")}. Staff pay is not recorded here. Receipts can be attached later in the app.`,
    input: z.object({
      amount_baht: z.number().positive().max(10_000_000), category: z.string().max(40), vendor: z.string().trim().min(1).max(150).describe("Who was paid"),
      date: ymdArg.optional().describe("Defaults to today"), branch: branchArg.optional().describe("Leave out for a shared cost not tied to one branch"),
      paid_by: z.enum(["CASH", "TRANSFER", "CARD", "OTHER"]).optional().describe(PAYMENT_METHODS.map(p => `${p.value} = ${p.label}`).join(", ")),
      note: z.string().trim().max(500).optional(),
      same_as_existing_ok: z.boolean().optional().describe("Only after the owner has said an identical entry is not a duplicate"),
    }),
    write: {},
    async run(a) {
      const cat = EXPENSE_CATEGORIES.find(c => c.value === a.category);
      if (!cat) throw new ToolError(`ไม่รู้จักหมวด "${a.category}"`);
      if (["salary", "commission_bonus", "labor"].includes(cat.value)) throw new ToolError("เงินพนักงานต้องบันทึกในหน้าพนักงาน เพื่อให้ยอดคงเหลือถูกต้อง");
      const branch = a.branch ? pickBranch(await branches(), a.branch) : null, date = a.date ?? bangkokTodayStr(), satang = Math.round(a.amount_baht * 100);
      if (!a.same_as_existing_ok) {
        const twin = await prisma.expense.findFirst({ where: { date: range(date, date), totalAmount: satang, status: { not: "VOIDED" }, branchId: branch?.id ?? null }, select: { vendor: true, notes: true } });
        if (twin) throw new ToolError(`วันนั้นมีรายจ่าย ${a.amount_baht} บาทอยู่แล้ว (${[twin.vendor, twin.notes].filter(Boolean).join(" · ") || "ไม่มีชื่อ"}) — ถามเจ้าของก่อนว่าเป็นคนละรายการไหม ถ้าใช่ให้ส่ง same_as_existing_ok`);
      }
      const r = await call(createExpense, "POST", none, {
        branchId: branch?.id ?? null, category: cat.value, vendor: a.vendor, date, items: [], totalAmount: satang, manualAmount: satang, vatMode: "NONE",
        paymentMethod: a.paid_by ?? null, paidDate: a.paid_by ? date : null, notes: a.note ?? null, status: "CONFIRMED",
      });
      const e = r.expense as { id: string; vendor: string | null; totalAmount: number };
      return { saved: true, expense_id: e.id, date, branch: branch?.name ?? "ส่วนกลาง", category: cat.label, vendor: e.vendor, baht: baht(e.totalAmount) };
    },
  }),

  tool({
    name: "send_stock",
    title: "ส่งของไปสาขา",
    description: "Record goods sent from one place to another. They leave the sender's stock now and are added when the receiving side presses received in the app. Find product_id with stock_levels.",
    input: z.object({
      from: z.string().max(60).describe('"home" (central store) or a branch'), to: z.string().max(60).describe('"home" or a branch'),
      items: z.array(z.object({ product_id: z.string().max(60), qty: z.number().int().min(1).max(999) })).min(1).max(100), note: z.string().trim().max(300).optional(),
    }),
    write: {},
    async run(a) {
      const [list, places] = await Promise.all([branches(), stockLocations()]);
      const place = (s: string) => (["home", "บ้าน"].includes(s.trim().toLowerCase()) ? HOME : pickBranch(list, s).id);
      const from = place(a.from), to = place(a.to), ids = [...new Set(a.items.map(i => i.product_id))];
      if (ids.length !== a.items.length) throw new ToolError("มีสินค้าซ้ำในรายการ รวมจำนวนก่อน");
      const known = await prisma.product.findMany({ where: { id: { in: ids } }, select: { id: true, name: true, brand: true, size: true, levels: { where: { location: from }, select: { qty: true } } } });
      const gone = ids.filter(id => !known.some(k => k.id === id));
      if (gone.length) throw new ToolError(`ไม่พบสินค้า: ${gone.join(", ")}`);
      const just = await prisma.stockTransfer.findMany({ where: { status: "SENT", fromLocation: from, toLocation: to, sentAt: { gte: new Date(Date.now() - 10 * 60_000) } }, include: { items: true } });
      if (just.some(t => t.items.length === ids.length && a.items.every(i => t.items.some(x => x.productId === i.product_id && x.qtySent === i.qty)))) {
        throw new ToolError("เพิ่งส่งรายการเดียวกันนี้ไปเมื่อไม่ถึง 10 นาที ไม่ได้บันทึกซ้ำ");
      }
      const r = await call(stockAction, "POST", none, { action: "transfer", from, to, items: a.items.map(i => ({ productId: i.product_id, qty: i.qty })), note: a.note });
      const name = (id: string) => places.find(p => p.id === id)?.name ?? id;
      return {
        saved: true, transfer_id: r.transferId, from: name(from), to: name(to),
        items: a.items.map(i => { const p = known.find(k => k.id === i.product_id)!; return { product: [p.brand, p.name, p.size].filter(Boolean).join(" · "), qty: i.qty, left_at_sender: (p.levels[0]?.qty ?? 0) - i.qty }; }),
      };
    },
  }),
];
