import { requireAdmin } from "@/lib/admin-auth";
import { jsonSnapshot } from "@/lib/finance-audit";
import { validDay, workMinutes } from "@/lib/finance-math";
import { bangkokDayNoon, bangkokTodayStr } from "@/lib/payroll";
import { prisma } from "@/lib/prisma";
import { personRowIds } from "@/lib/staff-person";

const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

/**
 * PUT — an admin sets one employee's clock-in / clock-out for one day.
 * Out may be left empty today only (still at work): that corrects or adds the IN
 * scan, and the employee scans out as usual. Days already paid are locked until
 * the payout is reopened. Every change is kept in FinanceAudit.
 */
export async function PUT(request: Request) {
  const admin = await requireAdmin().catch((e: unknown) => e as Response);
  if (admin instanceof Response) return admin;
  try {
    const b = await request.json();
    const staffId = String(b.staffId ?? ""), day = String(b.date ?? "");
    const inText = String(b.clockIn ?? ""), outText = String(b.clockOut ?? "");
    const reason = String(b.reason ?? "").trim().slice(0, 200);
    const today = bangkokTodayStr();
    if (!staffId || !validDay(day)) throw new Error("วันที่หรือพนักงานไม่ถูกต้อง");
    if (!TIME.test(inText)) throw new Error("ใส่เวลาเข้า");
    if (outText && !TIME.test(outText)) throw new Error("เวลาออกไม่ถูกต้อง");
    if (day > today) throw new Error("ยังไม่ถึงวันนี้ ใส่เวลาล่วงหน้าไม่ได้");
    if (!outText && day !== today) throw new Error("ใส่เวลาออกด้วย");
    const clockIn = new Date(`${day}T${inText}:00+07:00`);
    const clockOut = outText ? new Date(`${day}T${outText}:00+07:00`) : null;
    if (clockOut && clockOut <= clockIn) throw new Error("เวลาออกต้องหลังเวลาเข้า");
    if ((clockOut ?? clockIn).getTime() > Date.now()) throw new Error("เวลาที่ใส่ยังมาไม่ถึง");

    await prisma.$transaction(async tx => {
      // Same lock as the payroll screen, so a day cannot be paid while its times change.
      await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${`payroll:${staffId}:${day}`}))::text`;
      const staff = await tx.staff.findUnique({ where: { id: staffId }, select: { id: true, branchId: true } });
      if (!staff) throw new Error("ไม่พบพนักงาน");
      const date = bangkokDayNoon(day);
      const where = { staffId_date: { staffId, date } };
      const payout = await tx.staffDailyPayout.findUnique({ where, select: { status: true } });
      if (payout?.status === "PAID")
        throw new Error("วันนี้จ่ายค่าตอบแทนไปแล้ว ต้องกดเปิดแก้ไขที่หน้าเงินเดือนและค่ามือก่อน");

      const old = await tx.staffAttendance.findUnique({ where });
      const firstIn = old ? null : await tx.clockPunch.findFirst({ where: { staffId, date, kind: "IN" }, orderBy: { at: "asc" } });
      if (old && !clockOut) throw new Error("ใส่เวลาออกด้วย");
      const wasIn = old?.clockIn ?? firstIn?.at;
      const changed = (wasIn && wasIn.getTime() !== clockIn.getTime()) || (old && old.clockOut.getTime() !== clockOut?.getTime());
      if (changed && !reason) throw new Error("ใส่เหตุผลที่แก้เวลา");
      if (!changed && (old || !clockOut) && wasIn) return; // nothing new

      // The same hours on another branch row would pay the person twice.
      const others = (await personRowIds(staffId, tx)).filter(x => x !== staffId);
      const clash = await tx.staffAttendance.findFirst({
        where: { staffId: { in: others }, date, clockIn: { lt: clockOut ?? new Date() }, clockOut: { gt: clockIn } },
        select: { staff: { select: { branch: { select: { name: true } } } } },
      });
      if (clash) throw new Error(`เวลานี้ซ้ำกับที่ลงไว้ที่ ${clash.staff.branch.name}`);

      let recordId: string, after: unknown;
      if (clockOut) {
        const breakMinutes = old?.breakMinutes ?? 0;
        workMinutes(clockIn, clockOut, breakMinutes);
        const data = { clockIn, clockOut, confirmedBy: admin.username, notes: reason || (old?.notes ?? "") };
        const row = await tx.staffAttendance.upsert({ where, create: { staffId, date, breakMinutes, ...data }, update: data });
        recordId = row.id; after = row;
      } else {
        const row = firstIn
          ? await tx.clockPunch.update({ where: { id: firstIn.id }, data: { at: clockIn } })
          : await tx.clockPunch.create({ data: { staffId, branchId: staff.branchId, date, kind: "IN", at: clockIn } });
        recordId = row.id; after = { ...row, reason };
      }
      const before = old ?? firstIn;
      await tx.financeAudit.create({
        data: {
          entity: "ATTENDANCE", recordId, action: before ? "UPDATE" : "CREATE", actor: admin.username,
          ...(before ? { before: jsonSnapshot(before) } : {}), after: jsonSnapshot(after),
        },
      });
    });
    return Response.json({ ok: true });
  } catch (e) {
    return Response.json({ error: e instanceof Error ? e.message : "บันทึกไม่สำเร็จ" }, { status: 400 });
  }
}
