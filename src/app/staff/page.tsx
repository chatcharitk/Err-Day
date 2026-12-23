import { redirect } from "next/navigation";
import { loadHeldMemberships } from "@/lib/membership-held";
import { prisma } from "@/lib/prisma";
import { BRANCH_ORDER } from "@/lib/branch-order";
import { getCurrentStaffPerson } from "@/lib/staff-auth";
import { maskPhone } from "@/lib/staff-person";
import StaffDashboard from "./StaffDashboard";
import { hiddenWeeks, mondayKey } from "@/lib/shift-visibility";
import { loadCheerDue } from "@/lib/cheer-due-list";
import { VOUCHER_SKUS } from "@/lib/voucher-skus";

export const dynamic  = "force-dynamic"; // cookie-dependent
export const metadata = { title: "ตารางงานของฉัน — err.day" };

const SALE_ONLY_SKUS = ["svc-membership-30d", "svc-buffet", "svc-pkg5", "svc-retail", ...VOUCHER_SKUS];

function ymd(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
function mondayOf(d: Date): Date {
  const c = new Date(d);
  const dow = c.getDay();
  c.setDate(c.getDate() + (dow === 0 ? -6 : 1 - dow));
  c.setHours(0, 0, 0, 0);
  return c;
}

export default async function StaffHome() {
  const me = await getCurrentStaffPerson();
  if (!me) redirect("/staff/login");

  const now    = new Date();
  const monday = mondayOf(now);
  // This week and next, so staff can see their upcoming shifts too.
  const sunday = new Date(monday); sunday.setDate(monday.getDate() + 13); sunday.setHours(23, 59, 59, 999);

  // Bookings at EVERY branch — staff can see who is coming in anywhere (cover,
  // prep, swaps); the page defaults to their own branch with a switcher. The
  // "ของฉัน" pill on each row still highlights the ones assigned to them.
  const [weekBookings, shifts] = await Promise.all([
    prisma.booking.findMany({
      where: {
        branch:    { isActive: true },
        date:      { gte: monday, lte: sunday },
        status:    { notIn: ["CANCELLED"] },
        serviceId: { notIn: SALE_ONLY_SKUS },
      },
      select: {
        id:         true,
        date:       true,
        startTime:  true,
        endTime:    true,
        status:     true,
        totalPrice: true,
        internalNotes: true,
        staffId:    true,
        checkedInAt: true,
        customerId: true,
        cheers:     { select: { staff: { select: { name: true } } } },
        couponCampaign: { select: { code: true, name: true } },
        service:    { select: { name: true, nameTh: true } },
        customer:   { select: { name: true, phone: true, nickname: true } },
        staff:      { select: { id: true, name: true } },
        branchId:   true,
        branch:     { select: { name: true } },
      },
      orderBy: [{ date: "asc" }, { startTime: "asc" }],
    }),
    prisma.staffShift.findMany({
      where: { staffId: { in: me.person.staffIds }, date: { gte: monday, lte: sunday } },
      select: { date: true, startTime: true, endTime: true, staff: { select: { branch: { select: { name: true } } } } },
      orderBy: [{ date: "asc" }, { startTime: "asc" }, { staff: { branch: BRANCH_ORDER } }],
    }),
  ]);

  // Weeks the owner hasn't published yet are left out of "ของฉัน".
  const hidden = await hiddenWeeks([...new Set(shifts.map(sh => mondayKey(sh.date.toISOString().slice(0, 10))))]);
  const visibleShifts = shifts.filter(sh => !hidden.has(mondayKey(sh.date.toISOString().slice(0, 10))));

  const todayStr = ymd(now);
  // Only today's and later — the reminder matters when the customer comes in.
  const held = await loadHeldMemberships(weekBookings.filter(b => ymd(b.date) >= todayStr).map(b => b.customerId));
  const weekData = {
    todayStr,
    bookings: weekBookings.map(b => ({
      id:               b.id,
      date:             ymd(b.date),
      startTime:        b.startTime,
      endTime:          b.endTime,
      status:           b.status as string,
      totalPrice:       b.totalPrice,
      notes:            b.internalNotes,
      staffId:          b.staffId,
      staffName:        b.staff?.name ?? null,
      isMine:           !!b.staffId && me.person.staffIds.includes(b.staffId),
      serviceName:      b.service.nameTh || b.service.name,
      customerName:     b.customer.name,
      customerPhone:    maskPhone(b.customer.phone),
      customerNickname: b.customer.nickname,
      branchId:         b.branchId,
      branchName:       b.branch.name.replace("err.day ", ""),
      inService:        !!b.checkedInAt && b.status !== "COMPLETED",
      cheeredBy:        [...new Set(b.cheers.map(c => c.staff.name))],
      heldMembership:   held.has(b.customerId),
      coupon:           b.couponCampaign,
    })),
    shifts: visibleShifts.map(s => ({
      date:      ymd(s.date),
      startTime: s.startTime,
      endTime:   s.endTime,
      branchName: me.person.branchIds.length > 1 ? s.staff.branch.name.replace("err.day ", "") : null,
    })),
  };

  const [branches, cheerDue] = await Promise.all([
    prisma.branch.findMany({ where: { isActive: true }, select: { id: true, name: true }, orderBy: BRANCH_ORDER }),
    // Only customers this stylist did — due in the last 7 days, not back yet.
    loadCheerDue({ staffIds: me.person.staffIds, graceDays: 6 }),
  ]);
  return (
    <StaffDashboard
      me={me}
      week={weekData}
      branches={branches.map(b => ({ id: b.id, name: b.name.replace("err.day ", "") }))}
      myBranchIds={me.person.branchIds}
      cheerDue={cheerDue.map(c => ({ customerId: c.customerId, customerName: c.customerName, serviceName: c.serviceName, kind: c.kind, visitYmd: c.visitYmd, dueYmd: c.dueYmd }))}
    />
  );
}
