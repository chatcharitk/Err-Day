/** What an AI app can look up. Everything here is read-only. */
import * as z from "zod";
import { prisma } from "@/lib/prisma";
import { RETAIL_CATEGORY, SALE_ONLY_SKUS } from "@/lib/capacity";
import { customerLabel } from "@/lib/customer-name";
import { customerSearchWhere, rankCustomers } from "@/lib/customer-search";
import { EXPENSE_CATEGORIES, normalizeExpenseCategory } from "@/lib/expenses";
import { addonsOfferedWhere, serviceOfferedOn } from "@/lib/addon-availability";
import { serviceMemberRate } from "@/lib/member-pricing";
import { findCustomerPackagesForAdmin, isNoExpiryDate } from "@/lib/packages";
import { bangkokTodayStr } from "@/lib/payroll";
import { PAY_TYPES } from "@/lib/payslip-shared";
import { buildBoard, earliestStart, freeStarts, hhmm, rangesText } from "@/lib/plan-board";
import { getServicePromotion, resolveServicePrice } from "@/lib/promotions";
import { staffOverview } from "@/lib/staff-profile";
import { STATUS_META } from "@/lib/staff-status";
import { pendingTransfers, productLabel, stockLocations, stockRows } from "@/lib/stock";
import { tipIncomeSatang } from "@/lib/tip-income";
import type { Prisma } from "@/generated/prisma/client";
import { loadDay } from "./fit";
import { branches, pickBranch, serviceAt, ToolError } from "./lookup";
import { baht, branchArg, clock, nowMinutes, range, tool, ymd, ymdArg } from "./tool";

const phoneOf = (p: string) => (p.startsWith("walkin-") ? null : p);
const STATUS: Record<string, string> = { PENDING: "รอยืนยัน", CONFIRMED: "ยืนยันแล้ว", COMPLETED: "เสร็จแล้ว", CANCELLED: "ยกเลิก", NO_SHOW: "ไม่มา" };

export const BOOKING_SELECT = {
  id: true, date: true, startTime: true, endTime: true, status: true, totalPrice: true, tipSatang: true, paidAt: true,
  notes: true, internalNotes: true, branchId: true, serviceId: true, staffId: true, customerId: true,
  customer: { select: { name: true, nickname: true, phone: true } },
  service: { select: { nameTh: true, name: true, endsOn: true } },
  staff: { select: { name: true } },
  extraStaff: { select: { staff: { select: { name: true } } } },
  addons: { select: { price: true, addon: { select: { nameTh: true, availableUntil: true } } } },
} as const;
/** Bookings where this stylist is the main one or helping. */
export const withStaff = (staff: Prisma.StaffWhereInput) => ({ OR: [{ staff }, { extraStaff: { some: { staff } } }] });
type BookingRow = NonNullable<Awaited<ReturnType<typeof oneBooking>>>;
const oneBooking = (id: string) => prisma.booking.findUnique({ where: { id }, select: BOOKING_SELECT });

export function bookingView(b: BookingRow, branchName: string) {
  return {
    booking_id: b.id, branch: branchName, date: ymd(b.date), time: `${b.startTime}–${b.endTime}`,
    customer: customerLabel(b.customer), customer_id: b.customerId, phone: phoneOf(b.customer.phone),
    service: b.service.nameTh || b.service.name, addons: b.addons.map(a => a.addon.nameTh), staff: b.staff?.name ?? null,
    ...(b.extraStaff.length ? { also_staff: b.extraStaff.map(x => x.staff.name) } : {}),
    status: STATUS[b.status] ?? b.status, paid: !!b.paidAt, price_baht: baht(b.totalPrice), tip_baht: baht(b.tipSatang),
    customer_note: b.notes, internal_note: b.internalNotes === b.notes ? null : b.internalNotes,
  };
}

export async function findBooking(id: string) {
  const [b, list] = await Promise.all([oneBooking(id), branches()]);
  if (!b) throw new ToolError(`ไม่พบคิว ${id}`);
  return { row: b, view: bookingView(b, list.find(x => x.id === b.branchId)?.name ?? b.branchId) };
}

export const READ_TOOLS = [
  tool({
    name: "today_overview",
    title: "ภาพรวมวันนี้",
    description: "Today at a glance (Bangkok time), per branch: number of appointments by status, sales so far, finished-but-unpaid, the next appointments, and which staff are working / late / off. Also returns today's date. Start here when the owner asks how the shop is doing.",
    input: z.object({}),
    async run() {
      const today = bangkokTodayStr(), now = clock();
      const [list, rows, staff, sales] = await Promise.all([
        branches(),
        prisma.booking.findMany({ where: { date: range(today, today), serviceId: { notIn: SALE_ONLY_SKUS } }, orderBy: { startTime: "asc" }, select: BOOKING_SELECT }),
        staffOverview(false),
        prisma.booking.findMany({ where: { date: range(today, today), status: "COMPLETED" }, select: { branchId: true, date: true, totalPrice: true, tipSatang: true } }),
      ]);
      return {
        today, time_now: now,
        branches: list.map(b => {
          const mine = rows.filter(r => r.branchId === b.id);
          const count = (s: string) => mine.filter(r => r.status === s).length;
          return {
            branch: b.name,
            appointments: { pending: count("PENDING"), confirmed: count("CONFIRMED"), completed: count("COMPLETED"), no_show: count("NO_SHOW"), cancelled: count("CANCELLED") },
            sales_baht: baht(sales.filter(s => s.branchId === b.id).reduce((v, s) => v + s.totalPrice + tipIncomeSatang(s.date, s.tipSatang), 0)),
            finished_not_paid: mine.filter(r => r.status === "COMPLETED" && !r.paidAt).length,
            next: mine.filter(r => (r.status === "PENDING" || r.status === "CONFIRMED") && r.endTime > now).slice(0, 6)
              .map(r => ({ booking_id: r.id, time: r.startTime, customer: customerLabel(r.customer), service: r.service.nameTh, staff: r.staff?.name ?? null, status: STATUS[r.status] })),
          };
        }),
        staff: staff.people.map(p => ({ name: p.name, status: STATUS_META[p.status].label, today: p.today.map(t => ({ branch: t.branch, shift: t.shift, in: hm(t.clockIn), out: hm(t.clockOut) })) })),
      };
    },
  }),

  tool({
    name: "list_bookings",
    title: "ดูคิวจอง",
    description: "Appointments between two dates (max 31 days), with customer, phone, service, stylist, status, price and notes. Cancelled ones are left out unless asked for.",
    input: z.object({
      branch: branchArg.optional().describe("Leave out for all branches"),
      from: ymdArg, to: ymdArg.optional().describe("Defaults to the same day as `from`"),
      staff_name: z.string().max(60).optional().describe("Only this stylist (part of the name is enough)"),
      include_cancelled: z.boolean().optional(),
    }),
    async run(a) {
      const list = await branches();
      const branch = a.branch ? pickBranch(list, a.branch) : null;
      const rows = await prisma.booking.findMany({
        where: {
          date: range(a.from, a.to ?? a.from, 31), serviceId: { notIn: SALE_ONLY_SKUS }, branchId: branch ? branch.id : { in: list.map(b => b.id) },
          ...(a.include_cancelled ? {} : { status: { not: "CANCELLED" as const } }),
          ...(a.staff_name ? withStaff({ name: { contains: a.staff_name.trim() } }) : {}),
        },
        orderBy: [{ date: "asc" }, { startTime: "asc" }, { id: "asc" }], take: 301, select: BOOKING_SELECT,
      });
      return {
        count: Math.min(rows.length, 300), more_not_shown: rows.length > 300,
        bookings: rows.slice(0, 300).map(r => bookingView(r, list.find(b => b.id === r.branchId)!.name)),
      };
    },
  }),

  tool({
    name: "find_free_slots",
    title: "หาช่องว่าง",
    description: "When a branch still has stylists free on a day, for a service (or a length in minutes) and a number of customers coming at the same time. Uses the shift roster, bookings and blocked times.",
    input: z.object({
      branch: branchArg, date: ymdArg,
      service: z.string().max(120).optional().describe("Service name or id; its length is used"),
      duration_min: z.number().int().min(15).max(480).optional().describe("Length in minutes if no service is given (default 60)"),
      people: z.number().int().min(1).max(5).optional().describe("Customers arriving together, each with their own stylist"),
    }),
    async run(a) {
      const branch = pickBranch(await branches(), a.branch);
      const service = a.service ? await serviceAt(branch, a.service) : null;
      const duration = a.duration_min ?? service?.duration ?? 60, people = a.people ?? 1;
      const today = bangkokTodayStr();
      const day = await loadDay(branch.id, a.date);
      const starts = freeStarts(day, buildBoard(day), duration, earliestStart(a.date, today, nowMinutes())).filter(s => s.count >= people);
      const names = new Map(day.staff.map(s => [s.id, s.name]));
      return {
        branch: branch.name, date: a.date, open: `${hhmm(day.open)}–${hhmm(day.close)}`, service: service?.name, duration_min: duration, people,
        staff_on_shift: day.staff.map(s => `${s.name} ${s.shifts.map(x => `${hhmm(x.a)}–${hhmm(x.z)}`).join(", ")}`),
        ...(day.staff.length ? {} : { warning: "ยังไม่ได้ลงตารางงานของวันนี้ จึงบอกช่องว่างไม่ได้" }),
        can_start_at: rangesText(starts.map(s => s.t)) || "เต็ม",
        by_start: starts.filter(s => s.t % 30 === 0).map(s => ({ time: hhmm(s.t), free: s.count, staff: s.laneIds.map(id => names.get(id)).filter(Boolean) })),
      };
    },
  }),

  tool({
    name: "list_services",
    title: "บริการและราคา",
    description: "Services of a branch with normal price, member price and length, plus the add-ons on offer. `promo` is there while a promotion runs on `date`: that is then the price charged. Retail products are not listed.",
    input: z.object({ branch: branchArg, search: z.string().max(80).optional(), date: ymdArg.optional().describe("Appointment day the prices are for; defaults to today") }),
    async run(a) {
      const branch = pickBranch(await branches(), a.branch), day = a.date ?? bangkokTodayStr(), q = a.search?.trim().toLowerCase();
      const [rows, addons] = await Promise.all([
        prisma.branchService.findMany({
          where: { branchId: branch.id, isActive: true, serviceId: { notIn: SALE_ONLY_SKUS }, service: { isActive: true, category: { not: RETAIL_CATEGORY } } },
          orderBy: [{ service: { category: "asc" } }, { price: "asc" }],
          select: { price: true, duration: true, service: { select: { id: true, name: true, nameTh: true, category: true, isPublic: true, endsOn: true, memberPrice: true, memberDiscountPercent: true } } },
        }),
        prisma.serviceAddon.findMany({ where: { isActive: true, ...addonsOfferedWhere(day) }, orderBy: { price: "asc" }, select: { id: true, nameTh: true, price: true } }),
      ]);
      return {
        branch: branch.name, prices_for: day,
        services: rows.filter(r => serviceOfferedOn(r.service, day) && (!q || `${r.service.nameTh} ${r.service.name} ${r.service.category}`.toLowerCase().includes(q))).map(r => {
          const member = serviceMemberRate({ price: r.price, ...r.service }), promo = getServicePromotion(r.service.id, day);
          const price = (isMember: boolean) => baht(resolveServicePrice({ serviceId: r.service.id, appointmentDate: day, listPrice: r.price, memberPrice: member, isMember }));
          return {
            service_id: r.service.id, name: r.service.nameTh || r.service.name, category: r.service.category,
            price_baht: baht(r.price), member_price_baht: baht(Math.min(r.price, member ?? r.price)),
            ...(promo ? { promo: { name: promo.labelTh, from: promo.startsOn, to: promo.endsOn, price_baht: price(false), member_price_baht: price(true) } } : {}),
            duration_min: r.duration, online: r.service.isPublic,
          };
        }),
        addons: addons.map(x => ({ addon_id: x.id, name: x.nameTh, price_baht: baht(x.price) })),
      };
    },
  }),

  tool({
    name: "search_customers",
    title: "ค้นหาลูกค้า",
    description: "Find customers by nickname, real name, LINE name or phone.",
    input: z.object({ query: z.string().trim().min(1).max(80) }),
    async run(a) {
      const pool = await prisma.customer.findMany({
        where: customerSearchWhere(a.query), orderBy: { name: "asc" }, take: 60,
        select: { id: true, name: true, nickname: true, lineDisplayName: true, phone: true, _count: { select: { bookings: { where: { status: "COMPLETED", serviceId: { notIn: SALE_ONLY_SKUS } } } } } },
      });
      return { customers: rankCustomers(pool, a.query, 15).map(c => ({ customer_id: c.id, name: customerLabel(c), phone: phoneOf(c.phone), finished_visits: c._count.bookings })) };
    },
  }),

  tool({
    name: "get_customer",
    title: "ข้อมูลลูกค้า",
    description: "One customer: contact, membership, packages left, upcoming appointments, last visits and total spent.",
    input: z.object({ customer_id: z.string().max(60) }),
    async run(a) {
      const today = bangkokTodayStr();
      const [c, packages, list, visits, spent] = await Promise.all([
        prisma.customer.findUnique({ where: { id: a.customer_id }, include: { membership: { include: { cycles: { where: { closedAt: null, paidAmount: { gt: 0 } }, select: { id: true }, take: 1 } } } } }),
        findCustomerPackagesForAdmin(a.customer_id),
        branches(),
        prisma.booking.findMany({ where: { customerId: a.customer_id, status: { not: "CANCELLED" } }, orderBy: [{ date: "desc" }, { startTime: "desc" }], take: 25, select: BOOKING_SELECT }),
        prisma.booking.aggregate({ where: { customerId: a.customer_id, status: "COMPLETED" }, _sum: { totalPrice: true }, _count: true }),
      ]);
      if (!c) throw new ToolError("ไม่พบลูกค้าคนนี้");
      const view = (r: BookingRow) => bookingView(r, list.find(b => b.id === r.branchId)?.name ?? r.branchId);
      const next = visits.filter(v => ymd(v.date) >= today && (v.status === "PENDING" || v.status === "CONFIRMED")).reverse();
      const m = c.membership, state = (waiting: boolean, paid: boolean) => (!waiting ? "ใช้งานอยู่" : paid ? "จ่ายแล้ว ยังไม่เริ่มใช้" : "สมัครไว้ ยังไม่ได้จ่าย");
      return {
        customer_id: c.id, name: customerLabel(c), phone: phoneOf(c.phone), line_connected: !!c.lineUserId, customer_since: ymd(c.createdAt),
        birthday: c.dateOfBirth ? ymd(c.dateOfBirth) : null, staff_note: c.notes,
        membership: m ? { label: m.label, state: state(m.pendingActivation, m.cycles.length > 0), expires: m.expiresAt && !m.pendingActivation ? ymd(m.expiresAt) : null, used: m.usagesUsed, allowed: m.usagesAllowed || "ไม่จำกัด" } : null,
        packages: packages.map(p => ({ name: p.spec.nameTh, state: state(p.pendingActivation, p.paidAmount > 0), expires: p.pendingActivation ? null : isNoExpiryDate(p.expiresAt) ? "ไม่มีวันหมดอายุ" : ymd(p.expiresAt), used: p.usagesUsed, limit: p.usageLimit || "ไม่จำกัด" })),
        finished_visits: spent._count, total_spent_baht: baht(spent._sum.totalPrice ?? 0),
        upcoming: next.map(view), last_visits: visits.filter(v => !next.includes(v)).slice(0, 10).map(view),
      };
    },
  }),

  tool({
    name: "sales_summary",
    title: "สรุปยอดขาย",
    description: "Sales between two dates (max 92 days), the same figures as the dashboard: finished bookings and counter sales plus tips. Totals per branch, day and payment method include tips; per service and stylist they do not. Call twice to compare two periods.",
    input: z.object({ from: ymdArg, to: ymdArg.optional().describe("Defaults to the same day as `from`"), branch: branchArg.optional().describe("Leave out for all branches") }),
    async run(a) {
      const list = await branches(), branch = a.branch ? pickBranch(list, a.branch) : null;
      const rows = await prisma.booking.findMany({
        where: { status: "COMPLETED", date: range(a.from, a.to ?? a.from, 92), ...(branch ? { branchId: branch.id } : {}) },
        select: {
          branchId: true, date: true, totalPrice: true, tipSatang: true, paidAt: true, customerId: true, serviceId: true,
          service: { select: { nameTh: true, name: true } }, staff: { select: { name: true } },
          receipts: { where: { voidedAt: null }, select: { paymentMethod: true }, take: 1 },
        },
      });
      type Row = (typeof rows)[number];
      const money = (r: Row) => r.totalPrice + tipIncomeSatang(r.date, r.tipSatang);
      const sum = (rs: Row[]) => rs.reduce((v, r) => v + money(r), 0);
      const by = (key: (r: Row) => string, tips = true) => {
        const m = new Map<string, Row[]>();
        for (const r of rows) m.set(key(r), [...(m.get(key(r)) ?? []), r]);
        return [...m.entries()].map(([k, rs]) => ({ key: k, count: rs.length, sales_baht: baht(tips ? sum(rs) : rs.reduce((v, r) => v + r.totalPrice, 0)) }));
      };
      const top = (x: ReturnType<typeof by>) => x.sort((p, q) => q.sales_baht - p.sales_baht).slice(0, 20);
      const unpaid = rows.filter(r => !r.paidAt);
      return {
        from: a.from, to: a.to ?? a.from, branch: branch?.name ?? "ทุกสาขา",
        sales_baht: baht(sum(rows)), of_which_tips_baht: baht(rows.reduce((v, r) => v + tipIncomeSatang(r.date, r.tipSatang), 0)),
        sales_count: rows.length, customers: new Set(rows.map(r => r.customerId)).size,
        finished_not_paid: { count: unpaid.length, baht: baht(sum(unpaid)) },
        by_branch: list.filter(b => !branch || b.id === branch.id).map(b => {
          const mine = rows.filter(r => r.branchId === b.id);
          return { key: b.name, count: mine.length, sales_baht: baht(sum(mine)) };
        }),
        by_day: by(r => ymd(r.date)).sort((p, q) => p.key.localeCompare(q.key)),
        by_payment: top(by(r => r.receipts[0]?.paymentMethod || "ไม่ระบุ")),
        top_services: top(by(r => r.service.nameTh || r.service.name, false)),
        by_staff: top(by(r => r.staff?.name ?? "ไม่ระบุช่าง", false)),
      };
    },
  }),

  tool({
    name: "list_expenses",
    title: "ดูรายจ่าย",
    description: "Recorded expenses between two dates (max 92 days): total, total per category, and the latest 100 entries. Drafts are counted apart.",
    input: z.object({
      from: ymdArg, to: ymdArg.optional(), branch: branchArg.optional().describe('Leave out for everything; "shared" = not tied to a branch'),
      category: z.string().max(40).optional().describe("Category code, as returned by this tool"),
    }),
    async run(a) {
      const list = await branches(), shared = a.branch?.trim().toLowerCase() === "shared";
      const branch = a.branch && !shared ? pickBranch(list, a.branch) : null;
      const rows = await prisma.expense.findMany({
        where: { status: { not: "VOIDED" }, date: range(a.from, a.to ?? a.from, 92), ...(shared ? { branchId: null } : branch ? { branchId: branch.id } : {}) },
        orderBy: [{ date: "desc" }, { createdAt: "desc" }],
        select: { id: true, branchId: true, category: true, vendor: true, date: true, totalAmount: true, paymentMethod: true, notes: true, status: true },
      });
      const label = new Map(EXPENSE_CATEGORIES.map(c => [c.value, c.label]));
      const cat = (r: { category: string }) => normalizeExpenseCategory(r.category);
      const mine = a.category ? rows.filter(r => cat(r) === normalizeExpenseCategory(a.category!)) : rows;
      const sure = mine.filter(r => r.status !== "DRAFT"), sum = (rs: typeof rows) => baht(rs.reduce((v, r) => v + r.totalAmount, 0));
      return {
        total_baht: sum(sure), count: sure.length, drafts: { count: mine.length - sure.length, baht: sum(mine.filter(r => r.status === "DRAFT")) },
        by_category: [...new Set(sure.map(cat))].map(c => ({ category: c, name: label.get(c) ?? c, baht: sum(sure.filter(r => cat(r) === c)) })).sort((p, q) => q.baht - p.baht),
        more_not_shown: mine.length > 100,
        latest: mine.slice(0, 100).map(r => ({
          date: ymd(r.date), branch: r.branchId ? list.find(b => b.id === r.branchId)?.name ?? r.branchId : "ส่วนกลาง", category: label.get(cat(r)) ?? r.category,
          vendor: r.vendor, baht: baht(r.totalAmount), paid_by: r.paymentMethod, note: r.notes, draft: r.status === "DRAFT",
        })),
      };
    },
  }),

  tool({
    name: "list_shifts",
    title: "ดูตารางงาน",
    description: "Who works when at a branch between two dates (max 31 days), and the times that are blocked for bookings.",
    input: z.object({ branch: branchArg, from: ymdArg, to: ymdArg.optional() }),
    async run(a) {
      const branch = pickBranch(await branches(), a.branch), dates = range(a.from, a.to ?? a.from, 31);
      const [staff, blocks] = await Promise.all([
        prisma.staff.findMany({
          where: { branchId: branch.id, isActive: true }, orderBy: { name: "asc" },
          select: { name: true, shifts: { where: { date: dates }, orderBy: [{ date: "asc" }, { startTime: "asc" }], select: { date: true, startTime: true, endTime: true } } },
        }),
        prisma.blockedSlot.findMany({ where: { branchId: branch.id, date: { gte: a.from, lte: a.to ?? a.from } }, orderBy: [{ date: "asc" }, { startTime: "asc" }], include: { staff: { select: { name: true } } } }),
      ]);
      return {
        branch: branch.name,
        staff: staff.map(s => ({ name: s.name, shifts: s.shifts.map(x => `${ymd(x.date)} ${x.startTime}–${x.endTime}`) })),
        blocked: blocks.map(b => ({ block_id: b.id, date: b.date, time: `${b.startTime}–${b.endTime}`, who: b.staff?.name ?? "ทั้งสาขา", reason: b.reason })),
      };
    },
  }),

  tool({
    name: "staff_summary",
    title: "สรุปพนักงาน",
    description: "Every staff member this month: branches, today's shift and clock-in, days worked, late days, OT hours, next day off, and pay (earned, already paid, left to pay).",
    input: z.object({}),
    async run() {
      const { branches: bs, people } = await staffOverview(true);
      return {
        month: bangkokTodayStr().slice(0, 7),
        staff: people.map(p => ({
          name: p.name, branches: p.branchIds.map(id => bs.find(b => b.id === id)?.name), status: STATUS_META[p.status].label,
          today: p.today.map(t => ({ branch: t.branch, shift: t.shift, in: hm(t.clockIn), out: hm(t.clockOut) })), next_day_off: p.nextOff,
          month: { days_worked: p.month.days, late_days: p.month.lateDays, missing_clock_records: p.month.missing, ot_hours: p.month.otHours },
          pay: p.pay && { type: PAY_TYPES[p.pay.payType], base_baht: baht(p.pay.baseSatang), this_month: p.pay.balance && {
            earned_baht: baht(p.pay.balance.totalSatang), paid_baht: baht(p.pay.balance.paidSatang), left_to_pay_baht: baht(p.pay.balance.remainingSatang),
          } },
        })),
      };
    },
  }),

  tool({
    name: "stock_levels",
    title: "ดูสต็อก",
    description: "How many of each product are at home (central store) and at each branch. Search by brand / name / size, or list only what is at or under its minimum. Also lists deliveries on the way.",
    input: z.object({
      search: z.string().max(80).optional().describe("Words that must all appear in brand, name, size or category"),
      only_low: z.boolean().optional().describe("Only products at or under the minimum somewhere"),
    }),
    async run(a) {
      const places = await stockLocations(), words = (a.search ?? "").toLowerCase().split(/\s+/).filter(Boolean);
      const [all, moving] = await Promise.all([stockRows(places), pendingTransfers(places)]);
      const low = (r: (typeof all)[number]) => places.filter(p => { const l = r.levels[p.id]; return l.min > 0 && l.qty <= l.min; }).map(p => p.short);
      const rows = all.filter(r => {
        const text = [r.brand, r.name, r.size, r.category].filter(Boolean).join(" ").toLowerCase();
        return words.every(w => text.includes(w)) && (!a.only_low || low(r).length);
      });
      return {
        count: rows.length, more_not_shown: rows.length > 150,
        products: rows.slice(0, 150).map(r => ({
          product_id: r.id, product: productLabel(r), unit: r.unit, qty: Object.fromEntries(places.map(p => [p.short, r.levels[p.id].qty])), low_at: low(r),
        })),
        on_the_way: moving.map(t => ({ from: t.fromName, to: t.toName, sent: ymd(new Date(t.sentAt)), items: t.items.map(i => `${i.label} × ${i.qtySent}`) })),
      };
    },
  }),
];

const hm = (iso: string | null) => (iso ? new Date(Date.parse(iso) + 7 * 3600000).toISOString().slice(11, 16) : null);
