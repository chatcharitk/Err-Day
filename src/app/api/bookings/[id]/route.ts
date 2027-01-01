import { after, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAdmin } from "@/lib/admin-auth";
import { SALE_ONLY_SKUS, timeToMins } from "@/lib/capacity";
import { groupMates, shiftMates } from "@/lib/group-booking";
import { sendBookingConfirmed, sendBookingTimeChanged, sendBookingCancelled, sendGroupBookingNotice } from "@/lib/notifications";
import { issueReceiptForBooking } from "@/lib/receipts";
import { withCommission } from "@/lib/commission";

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const _gate = await requireAdmin().catch((e: unknown) => e as Response);
  if (_gate instanceof Response) return _gate;

  const { id } = await params;
  const booking = await prisma.booking.findUnique({
    where: { id },
    include: { branch: true, service: true, staff: true, customer: true },
  });
  if (!booking) return NextResponse.json({ error: "Not found" }, { status: 404 });
  return NextResponse.json(booking);
}

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const gate = await requireAdmin().catch((e: unknown) => e as Response);
  if (gate instanceof Response) return gate;
  const admin = gate;

  try {
    const { id } = await params;
    const body = await request.json();
    const {
      status, staffId, notes, internalNotes, startTime, endTime, totalPrice, commissionSatang, tipSatang, serviceId, date,
      completedAt, receiptUrl, receiptUrls, paidAt,
      extraStaffIds, customerId: newCustomerId, branchId: newBranchId,
    } = body;

    // Don't let an appointment be turned into a sale-only SKU (membership /
    // package) unless it's also being completed — that would create a phantom
    // appointment. Sale-only sales belong to POS (always COMPLETED).
    if (serviceId !== undefined && SALE_ONLY_SKUS.includes(serviceId) && status !== "COMPLETED") {
      return NextResponse.json(
        { error: "ไม่สามารถเปลี่ยนคิวเป็นแพ็กเกจ/สมาชิกได้ (ขายผ่าน POS เท่านั้น)" },
        { status: 400 },
      );
    }
    if (commissionSatang !== undefined && commissionSatang !== null
      && (!Number.isFinite(Number(commissionSatang)) || Number(commissionSatang) < 0)) {
      return NextResponse.json({ error: "Invalid commission" }, { status: 400 });
    }

    if (tipSatang !== undefined
      && (tipSatang === null || !Number.isFinite(Number(tipSatang)) || Number(tipSatang) < 0)) {
      return NextResponse.json({ error: "Invalid tip" }, { status: 400 });
    }

    const slipList: string[] | undefined = Array.isArray(receiptUrls)
      ? receiptUrls.filter((u: unknown): u is string => typeof u === "string" && /^https?:\/\//.test(u)).slice(0, 20)
      : receiptUrl !== undefined ? (receiptUrl ? [receiptUrl] : []) : undefined;

    if (date !== undefined && !/^\d{4}-\d{2}-\d{2}$/.test(String(date))) {
      return NextResponse.json({ error: "วันที่ไม่ถูกต้อง" }, { status: 400 });
    }

    // Capture previous fields we need to compare after the update (paidAt so a
    // receipt upload preserves an earlier payment time instead of re-stamping).
    const needsPrev = status !== undefined || startTime !== undefined || endTime !== undefined
      || date !== undefined
      || !!receiptUrl || (Array.isArray(receiptUrls) && receiptUrls.length > 0) || paidAt !== undefined;
    const prev = needsPrev
      ? await prisma.booking.findUnique({ where: { id }, select: { status: true, date: true, startTime: true, endTime: true, customerId: true, paidAt: true, couponCampaignId: true, groupId: true } })
      : null;

    // Moving the day: only an open, unpaid, code-free appointment. A paid or
    // finished one belongs to its sales day; a code booking holds a slot (and a
    // validity window) of the day it was made for — remove the code first.
    const prevDay = prev?.date.toISOString().slice(0, 10);
    const dayMoved = date !== undefined && !!prev && String(date) !== prevDay;
    if (dayMoved) {
      const why = prev!.status === "CANCELLED" ? "คิวนี้ยกเลิกแล้ว"
        : prev!.status === "COMPLETED" || prev!.paidAt ? "คิวนี้คิดเงินแล้ว เปลี่ยนวันไม่ได้"
        : prev!.couponCampaignId ? "คิวนี้ใช้โค้ดสิทธิ์พิเศษ — เอาโค้ดออกก่อนจึงจะเปลี่ยนวันได้"
        : null;
      if (why) return NextResponse.json({ error: why }, { status: 409 });
    }

    // Staff moving one person of a group can bring the others along (body.moveGroup).
    const mates = body.moveGroup === true && prev?.groupId ? await groupMates(prev.groupId, id, prev.date) : [];

    // Update extra staff if provided
    if (Array.isArray(extraStaffIds)) {
      await prisma.bookingStaff.deleteMany({ where: { bookingId: id } });
      if (extraStaffIds.length > 0) {
        await prisma.bookingStaff.createMany({
          data: extraStaffIds.map((sid: string) => ({ bookingId: id, staffId: sid })),
          skipDuplicates: true,
        });
      }
    }

    // An old editor tab sends the commission back unchanged with every save; only
    // a different figure is a decision, and it replaces the per-service lines.
    const typed = commissionSatang === undefined || commissionSatang === null ? commissionSatang : Math.round(Number(commissionSatang));
    const newCommission = typed !== undefined
      && typed !== (await prisma.booking.findUnique({ where: { id }, select: { commissionSatang: true } }))?.commissionSatang;
    if (newCommission) await prisma.commissionLine.deleteMany({ where: { bookingId: id } });

    const update = () => prisma.booking.update({
      where: { id },
      data: {
        ...(status         !== undefined ? { status }                                : {}),
        ...(staffId        !== undefined ? { staffId: staffId || null }              : {}),
        ...(notes          !== undefined ? { notes: notes || null }                  : {}),
        ...(internalNotes  !== undefined ? { internalNotes: internalNotes || null }  : {}),
        ...(startTime      !== undefined ? { startTime }                             : {}),
        ...(endTime        !== undefined ? { endTime }                               : {}),
        ...(totalPrice     !== undefined ? { totalPrice: Number(totalPrice) }        : {}),
        ...(newCommission ? { commissionSatang: typed } : {}),
        ...(tipSatang      !== undefined ? { tipSatang: Math.round(Number(tipSatang)) } : {}),
        ...(serviceId      !== undefined ? { serviceId }                             : {}),
        ...(date           !== undefined ? { date: new Date(date + "T12:00:00") }   : {}),
        ...(newBranchId    !== undefined ? { branchId: newBranchId }                : {}),
        ...(newCustomerId  !== undefined ? { customerId: newCustomerId }            : {}),
        ...(completedAt    !== undefined ? { completedAt: completedAt ? new Date(completedAt) : null } : {}),
        // Slip images. `receiptUrls` is the full list; `receiptUrl` (single) is
        // still accepted and always mirrors the first image.
        ...(slipList !== undefined ? {
          receiptUrls: slipList,
          receiptUrl: slipList[0] ?? null,
          receiptUploadedAt: slipList.length > 0 ? new Date() : null,
          // A receipt/slip attached by an admin is payment evidence — stamp
          // paidAt (keeping an earlier payment time). Clearing the slips
          // leaves paidAt alone; un-pay explicitly via the paidAt field.
          ...(slipList.length > 0 ? { paidAt: prev?.paidAt ?? new Date() } : {}),
        } : {}),
        // Explicit mark-paid / un-paid (admin-only route). Placed after the
        // receipt spread so an explicit value always wins.
        ...(paidAt         !== undefined ? { paidAt: paidAt ? new Date(paidAt) : null } : {}),
      },
      include: { branch: true, service: true, staff: true, customer: true },
    });
    // Changing the service changes what it earns (ค่าคอม follows, see lib/commission).
    const { result: booking, kept: commissionKept } = serviceId !== undefined && !newCommission
      ? await withCommission(id, update)
      : { result: await update(), kept: null };

    // Before the notification below, so its one card already shows everyone's new time.
    if (prev && mates.length > 0) {
      await shiftMates(mates, timeToMins(booking.startTime) - timeToMins(prev.startTime), booking.date.toISOString().slice(0, 10));
    }

    // Payment just recorded (null → set) through any admin path — slip confirm,
    // receipt/slip upload, explicit mark-paid. Awaited rather than fired off:
    // a receipt is a record, not a notification, and it must not be cut short
    // when the function returns. Non-fatal — the payment itself is already saved.
    if (booking.paidAt && !prev?.paidAt) {
      try {
        await issueReceiptForBooking(booking.id, {
          issuedByAdminId: admin.id,
          issuedByName:    admin.name,
        });
      } catch (e) {
        console.error("[receipt] issue on mark-paid failed", e);
      }
    }

    // Fire-and-forget LINE confirmation when status flips to CONFIRMED.
    if (status === "CONFIRMED" && prev?.status !== "CONFIRMED") {
      after(() => sendBookingConfirmed(booking.id).catch(e => console.error("[notify] booking confirmed failed", e)));
    }

    // Notify customer + staff when the booking is cancelled by the shop.
    if (status === "CANCELLED" && prev?.status !== "CANCELLED") {
      after(() => sendBookingCancelled(booking.id).catch(e => console.error("[notify] booking cancelled failed", e)));
    }

    // Notify customer + refresh the branch group's today-list when start time
    // or the day changes (admin reschedule). The group notice is a no-op for
    // non-today or already-past slots.
    if (prev && ((startTime !== undefined && startTime !== prev.startTime) || dayMoved)) {
      after(() => sendBookingTimeChanged(booking.id, prev.startTime, prev.endTime, dayMoved ? prevDay : undefined)
        .catch(e => console.error("[notify] time changed failed", e)));
      after(() => sendGroupBookingNotice(booking.id, "changed")
        .catch(e => console.error("[notify] group time changed failed", e)));
    }

    return NextResponse.json({ ...booking, commissionKept });
  } catch (error) {
    console.error(error);
    return NextResponse.json({ error: "Failed to update booking" }, { status: 500 });
  }
}

export async function DELETE(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const _gate = await requireAdmin().catch((e: unknown) => e as Response);
  if (_gate instanceof Response) return _gate;

  try {
    const { id } = await params;
    await prisma.booking.delete({ where: { id } });
    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error(error);
    return NextResponse.json({ error: "Failed to delete booking" }, { status: 500 });
  }
}
