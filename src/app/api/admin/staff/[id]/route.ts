import { NextResponse } from "next/server";
import { revalidateTag } from "next/cache";
import { requireAdmin } from "@/lib/admin-auth";
import { numberIn } from "@/lib/finance-math";
import { jsonSnapshot } from "@/lib/finance-audit";
import { prisma } from "@/lib/prisma";
import type { Prisma } from "@/generated/prisma/client";
import { PAY_CADENCES, PAY_TYPES } from "@/lib/payslip-shared";
import { parseSsoSetting, type SsoSetting } from "@/lib/sso";
import { setSso, ssoOf, ssoSettings } from "@/lib/sso-enrolled";
import { personRowIds, mainRowOf, personFieldsOf } from "@/lib/staff-person";

class UserError extends Error {}

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const _gate = await requireAdmin().catch((e: unknown) => e as Response);
  if (_gate instanceof Response) return _gate;

  try {
    const { id } = await params;
    const body = await request.json();
    const { name, phone, weeklyOff, branchId, commissionRate, isActive,
            payType, baseSatang, payCadence, otRateSatang, normalWorkMinutes, sso } = body;

    const financeEdit = [payType, baseSatang, payCadence, otRateSatang, normalWorkMinutes, sso].some(v => v !== undefined);
    if (financeEdit && _gate.role !== "OWNER") return NextResponse.json({ error: "เฉพาะเจ้าของเท่านั้น" }, { status: 403 });
    let ssoSetting: SsoSetting | null | undefined;
    if (sso !== undefined) {
      try { ssoSetting = parseSsoSetting(sso); } catch (e) { throw new UserError((e as Error).message); }
    }
    if (normalWorkMinutes !== undefined) numberIn(normalWorkMinutes, "ชั่วโมงปกติ", 1, 1440);
    if (baseSatang !== undefined) numberIn(baseSatang, "ฐานเงิน");
    if (otRateSatang !== undefined && otRateSatang !== null && otRateSatang !== "") numberIn(otRateSatang, "เรต OT");
    if (payType !== undefined && !Object.hasOwn(PAY_TYPES, payType)) {
      return NextResponse.json({ error: "invalid payType" }, { status: 400 });
    }
    if (payCadence !== undefined && !Object.hasOwn(PAY_CADENCES, payCadence)) {
      return NextResponse.json({ error: "invalid payCadence" }, { status: 400 });
    }

    if (weeklyOff !== undefined && !(Array.isArray(weeklyOff) && weeklyOff.length < 7
      && new Set(weeklyOff).size === weeklyOff.length && weeklyOff.every(n => Number.isInteger(n) && n >= 0 && n <= 6))) {
      return NextResponse.json({ error: "วันหยุดประจำไม่ถูกต้อง" }, { status: 400 });
    }

    // Name, phone, commission and pay belong to the PERSON: apply them to every
    // branch row that shares this phone (see PERSON_FIELDS). Branch / active
    // stay on this row only.
    const shared: Prisma.StaffUpdateManyMutationInput = {
      ...(name !== undefined ? { name: name.trim() } : {}),
      ...(phone !== undefined ? { phone: phone?.trim() || null } : {}),
      ...(weeklyOff !== undefined ? { weeklyOff } : {}),
      ...(commissionRate !== undefined ? { commissionRate: Number(commissionRate) } : {}),
      ...(normalWorkMinutes !== undefined ? { normalWorkMinutes } : {}),
      // ── Payroll config ──
      ...(payType !== undefined ? { payType } : {}),
      ...(baseSatang !== undefined ? { baseSatang: Math.max(0, Math.round(Number(baseSatang))) } : {}),
      ...(payCadence !== undefined ? { payCadence } : {}),
      ...(otRateSatang !== undefined
        ? { otRateSatang: otRateSatang === null || otRateSatang === "" ? null : Math.max(0, Math.round(Number(otRateSatang))) }
        : {}),
    };
    const own: Prisma.StaffUncheckedUpdateInput = {
      ...(branchId !== undefined ? { branchId } : {}),
      ...(isActive !== undefined ? { isActive } : {}),
    };

    const staff = await prisma.$transaction(async tx => {
    // Rows of this person BEFORE a phone edit (a new phone may also link this
    // person to rows that already carry that number — intended).
    const ids = await personRowIds(id, tx);
    if (phone !== undefined && !phone?.trim() && ids.length > 1) {
      throw new UserError("คนนี้ทำหลายสาขา ต้องมีเบอร์โทร (ใช้เชื่อมทุกสาขาเข้าด้วยกัน)");
    }
    const before = await tx.staff.findMany({ where: { id: { in: ids } } });
    if (Object.keys(shared).length) await tx.staff.updateMany({ where: { id: { in: ids } }, data: shared });
    // A new phone that matches rows already carrying it joins them into one
    // person — line up their shared fields with the person's main row.
    if (phone !== undefined) {
      const joined = await personRowIds(id, tx);
      if (joined.length > ids.length) {
        const main = await mainRowOf(joined, tx);
        if (main) await tx.staff.updateMany({ where: { id: { in: joined } }, data: personFieldsOf(main) as Prisma.StaffUpdateManyMutationInput });
      }
    }
    const updated = await tx.staff.update({ where: { id }, data: own, include: { branch: true } });
    if (financeEdit) {
      const after = await tx.staff.findMany({ where: { id: { in: ids } } });
      const pay = (r: { payType: string; baseSatang: number; otRateSatang: number | null; normalWorkMinutes: number }) =>
        jsonSnapshot({ payType: r.payType, baseSatang: r.baseSatang, otRateSatang: r.otRateSatang, normalWorkMinutes: r.normalWorkMinutes });
      for (const b of before) {
        const a = after.find(x => x.id === b.id)!;
        await tx.financeAudit.create({ data: { entity: "STAFF_PAY", recordId: b.id, action: "UPDATE", actor: _gate.username, before: pay(b), after: pay(a) } });
      }
    }
    if (ssoSetting !== undefined) {
      const was = ssoOf(await ssoSettings(ids, tx), ids);
      if (was?.employee !== ssoSetting?.employee || was?.support !== ssoSetting?.support || !was !== !ssoSetting) {
        await setSso(ids, ssoSetting, _gate.username, tx);
        await tx.financeAudit.create({ data: { entity: "STAFF_SSO", recordId: id, action: "UPDATE", actor: _gate.username, before: jsonSnapshot({ sso: was }), after: jsonSnapshot({ sso: ssoSetting }) } });
      }
    }
    return updated;
    });
    // Bust the cached per-branch staff lists so edits/branch moves show at once.
    revalidateTag("staff", "max");
    return NextResponse.json(staff);
  } catch (error) {
    if (error instanceof UserError) return NextResponse.json({ error: error.message }, { status: 400 });
    console.error(error);
    return NextResponse.json({ error: "Failed to update staff" }, { status: 500 });
  }
}

export async function DELETE(
  _request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const _gate = await requireAdmin().catch((e: unknown) => e as Response);
  if (_gate instanceof Response) return _gate;

  try {
    const { id } = await params;
    // Soft delete
    await prisma.staff.update({ where: { id }, data: { isActive: false } });
    revalidateTag("staff", "max");
    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error(error);
    return NextResponse.json({ error: "Failed to delete staff" }, { status: 500 });
  }
}
