import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getTakenSlots } from "@/lib/capacity";
import { onlineStartTimes } from "@/lib/slots";
import { branchHoursOn } from "@/lib/branch-hours";

/**
 * GET /api/availability?branchId=...&date=YYYY-MM-DD&duration=60[&serviceId=...][&staffId=...]
 * Returns the slots that are NOT bookable due to staff-capacity rules.
 *
 * Rule: a slot is bookable when (staff on shift covering the slot) > (overlapping bookings).
 * If no shifts are defined for the branch on this date, every active staff member is
 * treated as available (legacy fallback so the system works pre-shift-config).
 *
 * Open hours: Branch.openTime / closeTime (defaults 08:00–21:00) with the
 * per-branch day-of-week exceptions in lib/branch-hours.ts (สุขุมวิท Sunday
 * 10:00, เซ็นทรัลเวิลด์ Sat–Sun close 18:00).
 */
export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const branchId = searchParams.get("branchId");
  const date     = searchParams.get("date");
  const staffId  = searchParams.get("staffId") || null;
  const serviceId = searchParams.get("serviceId");
  const duration = parseInt(searchParams.get("duration") ?? "60");

  if (!branchId || !date) {
    return NextResponse.json({ error: "Missing params" }, { status: 400 });
  }

  // Fetch branch open/close hours
  const [branch, service] = await Promise.all([
    prisma.branch.findUnique({ where: { id: branchId }, select: { openTime: true, closeTime: true } }),
    serviceId ? prisma.service.findUnique({ where: { id: serviceId }, select: { advanceBookingRequired: true } }) : null,
  ]);
  const colour = service?.advanceBookingRequired ?? false;
  const { open: openTime, close: closeTime } = branchHoursOn({ id: branchId, ...branch }, date);

  // Bookable start times (last one 45 min before closing, 2 h for hair colour — see lib/slots.ts).
  // `slots` is returned so every customer page shows exactly this list.
  const taken = await getTakenSlots(branchId, date, duration, staffId, undefined, openTime, closeTime, colour);
  return NextResponse.json({ taken, slots: onlineStartTimes(openTime, closeTime, colour) });
}
