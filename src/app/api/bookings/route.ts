import { addonOfferedOn, serviceOfferedOn } from "@/lib/addon-availability";
import { after, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { checkCapacity, SALE_ONLY_SKUS } from "@/lib/capacity";
import { sendNewBookingNotifications } from "@/lib/notifications";
import { resolveServicePrice } from "@/lib/promotions";
import { hasMemberPricingOnDate, serviceMemberRate } from "@/lib/member-pricing";
import { issueReceiptForBookingTx } from "@/lib/receipts";
import { requireAdmin } from "@/lib/admin-auth";
import { BOOKING_TERMS_VERSION } from "@/lib/terms";
import { bookingRuleProblem, campaignByCode, couponNote, holdCampaignCoupon, lockCampaignSlot } from "@/lib/coupon-booking";
import { quoteCoupon } from "@/lib/coupon-rules";
import { branchHoursOn } from "@/lib/branch-hours";
import { bookedUntil, onlineStartTimes } from "@/lib/slots";

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const {
      branchId, serviceId, staffId, date, startTime, endTime: requestedEnd,
      totalPrice, name, nickname, phone, email, dateOfBirth, notes, internalNotes, addonIds,
      lineUserId, linePictureUrl, lineDisplayName, // from Line LIFF
      skipConflictCheck,            // trusted flag for POS / admin use
      isWalkin,                     // admin flag — skip customer info, use placeholder
      extraStaffIds,                // optional array of additional staff IDs
      commissionSatang,             // admin-only per-booking override
      tipSatang,                    // admin-only customer tip for this booking
      termsAccepted,                // customer ticked the late-arrival terms
      couponCode,                   // code typed on the booking page (bookable campaign)
    } = body;

    // Verified server-side — never trust the client's skipConflictCheck flag.
    const isAdminCaller = await requireAdmin().then(() => true, () => false);

    // Skipping the queue check, choosing a status (COMPLETED records a paid sale
    // and issues a receipt), walk-ins, extra stylists and internal notes are for
    // staff. The booking page sends none of them, so without a login: refuse.
    if (!isAdminCaller && (skipConflictCheck || body.status !== undefined || isWalkin
      || extraStaffIds !== undefined || internalNotes !== undefined)) {
      return NextResponse.json({ error: "กรุณาเข้าสู่ระบบแอดมินใหม่" }, { status: 401 });
    }

    // Customer-facing callers must never be able to influence staff payroll.
    // Supplying a manual commission therefore requires an admin session.
    if (commissionSatang !== undefined) {
      const gate = await requireAdmin().catch((e: unknown) => e as Response);
      if (gate instanceof Response) return gate;
      if (commissionSatang === null || !Number.isFinite(Number(commissionSatang)) || Number(commissionSatang) < 0) {
        return NextResponse.json({ error: "Invalid commission" }, { status: 400 });
      }
    }

    // A tip, like a manual commission, is staff-entered pay data.
    if (tipSatang !== undefined) {
      const gate = await requireAdmin().catch((e: unknown) => e as Response);
      if (gate instanceof Response) return gate;
      if (tipSatang === null || !Number.isFinite(Number(tipSatang)) || Number(tipSatang) < 0) {
        return NextResponse.json({ error: "Invalid tip" }, { status: 400 });
      }
    }

    // For walk-in bookings name/phone are optional; everything else is required
    if (!branchId || !serviceId || !date || !startTime || !requestedEnd) {
      return NextResponse.json({ error: "Missing required fields" }, { status: 400 });
    }
    if (!isWalkin && (!name || !phone)) {
      return NextResponse.json({ error: "Missing required fields" }, { status: 400 });
    }

    // Default status: admin/POS bookings (skipConflictCheck) are auto-CONFIRMED
    // — the admin made them, no separate confirm step needed. Customer online
    // bookings stay PENDING for the shop to review. An explicit body.status
    // (e.g. COMPLETED from "checkout now") always wins.
    const reqStatus = body.status ?? (skipConflictCheck ? "CONFIRMED" : "PENDING");

    // Sale-only SKUs (membership / package purchases) are POS transactions, not
    // appointments. Creating one as a PENDING/CONFIRMED booking produces a
    // "phantom" appointment that clutters schedules. Only POS may create them
    // (always COMPLETED). Reject any other attempt here.
    if (SALE_ONLY_SKUS.includes(serviceId) && reqStatus !== "COMPLETED") {
      return NextResponse.json(
        { error: "แพ็กเกจ/สมาชิกต้องขายผ่าน POS เท่านั้น (ไม่สามารถจองเป็นคิวได้)" },
        { status: 400 },
      );
    }

    let endTime: string = requestedEnd;

    // Internal-only services (e.g. cutting) are not offered to customers — only
    // a signed-in admin may book them. Verified server-side, same as above.
    if (!isAdminCaller) {
      const svc = await prisma.service.findUnique({ where: { id: serviceId }, select: { isPublic: true, endsOn: true, advanceBookingRequired: true } });
      if (svc && !svc.isPublic) {
        return NextResponse.json({ error: "บริการนี้ไม่เปิดให้จองออนไลน์" }, { status: 403 });
      }
      // Time-limited menu item: not bookable for an appointment after its last day.
      if (svc && !serviceOfferedOn(svc, String(date))) {
        return NextResponse.json({ error: "บริการนี้ไม่เปิดให้นัดหมายในวันที่เลือก" }, { status: 400 });
      }
      // Hair colour: last start two hours before closing, booked until closing at the latest.
      if (svc?.advanceBookingRequired) {
        const branch = await prisma.branch.findUnique({ where: { id: branchId }, select: { openTime: true, closeTime: true } });
        const { open, close } = branchHoursOn({ id: branchId, ...branch }, String(date));
        if (!onlineStartTimes(open, close, true).includes(startTime)) {
          return NextResponse.json({ error: "เวลานี้จองทำสีไม่ได้ กรุณาเลือกเวลาอื่น" }, { status: 409 });
        }
        endTime = bookedUntil(endTime, close, true);
      }
    }

    // Walk-in: use whatever was provided; fall back to placeholder if blank
    const finalName  = name?.trim()  || "Walk-in";
    const finalPhone = phone?.trim() || `walkin-${Date.now()}`;

    // Resolve add-on prices up front (read-only, safe outside the transaction).
    const addonRows = Array.isArray(addonIds) && addonIds.length > 0
      ? await prisma.serviceAddon.findMany({
          where: { id: { in: addonIds } },
          select: { id: true, price: true, commissionSatang: true, availableUntil: true },
        })
      : [];
    // An add-on past its last day can't be booked online (staff may still record one).
    if (!isAdminCaller && addonRows.some((a) => !addonOfferedOn(a, String(date)))) {
      return NextResponse.json({ error: "บริการเสริมนี้ไม่เปิดให้บริการในวันที่เลือก" }, { status: 400 });
    }
    const addonCreates = addonRows.map((a) => ({ addonId: a.id, price: a.price }));

    // Snapshot today's configured commission for every new booking. A manual
    // value from the admin booking form takes precedence.
    const serviceCommission = await prisma.service.findUnique({
      where: { id: serviceId },
      select: { commissionSatang: true, category: true },
    });

    // A booking-page code: the rules that don't depend on the customer are
    // checked here; the day's slot and "1 person 1 right" inside the lock below.
    const campaign = couponCode ? await campaignByCode(couponCode) : null;
    if (couponCode) {
      const problem = !campaign || !campaign.bookable
        ? "ไม่พบโค้ดนี้"
        : bookingRuleProblem(campaign, { branchId, serviceId, category: serviceCommission?.category ?? null, ymd: String(date) });
      if (problem) return NextResponse.json({ error: problem, coupon: true }, { status: 409 });
      // Staff entering a code for a customer: the code is one right per person, and
      // POS is what uses it up — so no anonymous walk-in, no "create + checkout now".
      if (isWalkin) {
        return NextResponse.json({ error: "โค้ดผูกกับลูกค้า 1 คน 1 สิทธิ์ — กรอกชื่อและเบอร์ลูกค้า (ไม่ใช่ Walk-in)", coupon: true }, { status: 409 });
      }
      if (reqStatus === "COMPLETED") {
        return NextResponse.json({ error: "คิวที่ใช้โค้ดต้องคิดเงินที่ POS — บันทึกคิวก่อน แล้วค่อยคิดเงิน", coupon: true }, { status: 409 });
      }
    }
    const defaultCommissionSatang =
      (serviceCommission?.commissionSatang ?? 0)
      + addonRows.reduce((sum, addon) => sum + addon.commissionSatang, 0);
    const savedCommissionSatang = commissionSatang !== undefined
      ? Math.round(Number(commissionSatang))
      : defaultCommissionSatang;

    // Critical section: capacity check + customer upsert + booking insert run in
    // ONE transaction guarded by a per-branch-day advisory lock. Without this,
    // two simultaneous requests for the last slot could both pass the capacity
    // check and both insert (TOCTOU double-booking). The lock serializes
    // concurrent online bookings for the same branch+day; it's released when the
    // transaction commits. Admin/POS bookings (skipConflictCheck) bypass both the
    // lock and the check, exactly as before.
    const outcome = await prisma.$transaction(async (tx) => {
      if (!skipConflictCheck) {
        // $executeRaw (not $queryRaw): pg_advisory_xact_lock returns void, which
        // $queryRaw can't deserialize. The lock is still taken as a side effect.
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`booking:${branchId}:${date}`})::int8)`;
        const result = await checkCapacity({
          branchId, date, startTime, endTime, staffId: staffId ?? null,
          online: true, db: tx,
        });
        if (!result.ok) return { ok: false as const, result };
      }

      if (campaign) {
        const known = await tx.customer.findUnique({ where: { phone: finalPhone }, select: { id: true } });
        const problem = await lockCampaignSlot(tx, campaign, { ymd: String(date), customerId: known?.id ?? null });
        if (problem) return { ok: false as const, couponError: problem };
      }

      // Upsert customer by phone, linking Line account + picture if provided.
      // dateOfBirth only writes when provided — a blank form field never wipes
      // a stored birthday (same rule as the membership signup API).
      const customer = await tx.customer.upsert({
        where: { phone: finalPhone },
        update: {
          name: finalName,
          ...(nickname          ? { nickname }                      : {}),
          email: email || undefined,
          ...(dateOfBirth       ? { dateOfBirth: new Date(dateOfBirth) } : {}),
          ...(lineUserId        ? { lineUserId }                    : {}),
          ...(linePictureUrl    ? { pictureUrl: linePictureUrl }    : {}),
          ...(lineDisplayName   ? { lineDisplayName }               : {}),
        },
        create: {
          name: finalName,
          phone: finalPhone,
          ...(nickname          ? { nickname }                      : {}),
          email: email || undefined,
          ...(dateOfBirth       ? { dateOfBirth: new Date(dateOfBirth) } : {}),
          ...(lineUserId        ? { lineUserId }                    : {}),
          ...(linePictureUrl    ? { pictureUrl: linePictureUrl }    : {}),
          ...(lineDisplayName   ? { lineDisplayName }               : {}),
        },
      });

      // Price is resolved here, for the APPOINTMENT date: promotion first, then
      // the member rate when the customer holds an active membership/package ON
      // that day (not merely today — a membership expiring before the visit
      // gives no discount, one starting before it does), else list price.
      // Customers always get exactly this price; a client-supplied total is not
      // trusted. A signed-in admin may have deliberately entered a LOWER total
      // (a manual discount) — keep that, but never let it exceed the resolved
      // price, and leave a deliberate ฿0 (comp) alone.
      let finalTotalPrice = Number(totalPrice) || 0;
      const bookingDate = new Date(date + "T12:00:00");
      const branchService = await tx.branchService.findUnique({
        where: { branchId_serviceId: { branchId, serviceId } },
        select: { price: true, service: { select: { memberPrice: true, memberDiscountPercent: true } } },
      });
      if (branchService) {
        const isMember = await hasMemberPricingOnDate(tx, customer.id, date);
        const servicePrice = resolveServicePrice({
          serviceId, appointmentDate: date,
          listPrice: branchService.price,
          memberPrice: serviceMemberRate({ price: branchService.price, ...branchService.service }),
          isMember,
        });
        const resolvedTotal = servicePrice + addonCreates.reduce((sum, addon) => sum + addon.price, 0);
        finalTotalPrice = isAdminCaller
          ? (finalTotalPrice > 0 ? Math.min(finalTotalPrice, resolvedTotal) : finalTotalPrice)
          : resolvedTotal;
        // The code's discount comes off what the customer will pay; POS applies
        // the same coupon at checkout (the customer holds it from now on).
        if (campaign) {
          const off = quoteCoupon(campaign, [
            { serviceId, category: serviceCommission?.category ?? null, amountSatang: servicePrice },
            ...addonCreates.map((a) => ({ serviceId: null, category: null, amountSatang: a.price })),
          ]).discountSatang;
          finalTotalPrice = Math.max(0, finalTotalPrice - off);
        }
      }

      const created = await tx.booking.create({
        data: {
          branchId,
          serviceId,
          staffId: staffId || null,
          customerId: customer.id,
          date: bookingDate, // noon local avoids UTC-midnight = prev-day-in-Thailand bug
          startTime,
          endTime,
          totalPrice: finalTotalPrice,
          commissionSatang: savedCommissionSatang,
          ...(tipSatang !== undefined ? { tipSatang: Math.round(Number(tipSatang)) } : {}),
          notes: notes || null,
          // Admin flows (e.g. the mobile "new booking" form) pass internalNotes
          // explicitly and never notes — a staff note must not leak to the
          // customer-facing side. Callers that only send notes (LIFF booking)
          // keep the original mirror-to-both behavior.
          internalNotes: [
            internalNotes !== undefined ? internalNotes : notes,
            campaign ? couponNote(campaign) : null,
          ].filter(Boolean).join("\n") || null,
          ...(campaign ? { couponCampaignId: campaign.id } : {}),
          status: reqStatus,
          // "Create + checkout in one go": when the caller creates the booking
          // already COMPLETED, stamp completedAt with the booking's own day so
          // back-dated records land on the right day in sales history / payroll.
          // An admin recording an already-finished sale means it was paid too.
          ...(reqStatus === "COMPLETED"
            ? { completedAt: bookingDate, paidAt: bookingDate }
            : {}),
          // Only the customer-facing form sends this. Admin/POS/walk-in bookings
          // leave it null rather than claiming a consent nobody gave.
          ...(termsAccepted
            ? { termsAcceptedAt: new Date(), termsVersion: BOOKING_TERMS_VERSION }
            : {}),
          ...(addonCreates.length > 0 ? { addons: { create: addonCreates } } : {}),
          ...(Array.isArray(extraStaffIds) && extraStaffIds.length > 0
            ? { extraStaff: { create: extraStaffIds.map((sid: string) => ({ staffId: sid })) } }
            : {}),
        },
        // Lean response: callers (CalendarView, NewBookingForm, BookingFlow) just
        // use this to redirect or refresh — they don't need the full Customer
        // (lineUserId, dateOfBirth, pictureUrl, etc.) or full Branch/Service.
        select: {
          id: true,
          date: true,
          startTime: true,
          endTime: true,
          totalPrice: true,
          commissionSatang: true,
          status: true,
          activatesMembership: true,
          paidAt: true,
          branchId: true,
          serviceId: true,
          staffId: true,
          customerId: true,
          customer: { select: { id: true, name: true, phone: true } },
          service:  { select: { id: true, name: true, nameTh: true, category: true } },
          staff:    { select: { id: true, name: true } },
        },
      });

      if (campaign) await holdCampaignCoupon(tx, campaign, customer.id);

      // Created already paid ("create + checkout in one go") — issue its receipt
      // in the same transaction, so a sale never exists without its document.
      if (created.paidAt) {
        await issueReceiptForBookingTx(tx, created.id);
      }

      return { ok: true as const, booking: created };
    });

    if (!outcome.ok && "couponError" in outcome) {
      return NextResponse.json({ error: outcome.couponError, coupon: true }, { status: 409 });
    }
    if (!outcome.ok) {
      const { result } = outcome;
      const msg =
        result.reason === "selected_staff_busy"      ? "Time slot not available for selected staff"
      : result.reason === "selected_staff_off_shift" ? "Selected staff is not on shift at this time"
      :                                                "No available staff at this time. Please choose a different time.";
      return NextResponse.json(
        { error: msg, scheduledCount: result.scheduledCount, occupiedCount: result.occupiedCount },
        { status: 409 },
      );
    }
    const booking = outcome.booking;

    // Respond immediately, then keep one bounded invocation alive for all three
    // notification channels. The coordinator shares one booking query and
    // overlaps external I/O instead of launching three untracked promises.
    after(() => sendNewBookingNotifications(booking.id));

    return NextResponse.json(booking, { status: 201 });
  } catch (error) {
    console.error("Booking error:", error);
    return NextResponse.json({ error: "Failed to create booking" }, { status: 500 });
  }
}
