import { prisma } from "@/lib/prisma";
import { requireOwner } from "@/lib/admin-auth";
import { numberIn, validDay } from "@/lib/finance-math";
import { jsonSnapshot } from "@/lib/finance-audit";
import { bangkokMonthRange, bangkokTodayStr } from "@/lib/payroll";
import { salaryBookDate } from "@/lib/payslip-shared";
import { mainRowOf, personRowIds } from "@/lib/staff-person";

/**
 * POST — record money already handed to an employee against one month's salary
 * (an advance, a weekly wage or the month-end payment). Saved as a normal
 * "salary" expense, so the books and the employee's balance use one record.
 * Edit, attach a slip or void it from the expense page.
 */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const gate = await requireOwner().catch((e: unknown) => e as Response);
  if (gate instanceof Response) return gate;
  try {
    const { id } = await params;
    const b = await request.json();
    const month = String(b.month ?? ""), paidDate = String(b.paidDate ?? ""), requestId = String(b.requestId ?? "");
    if (!/^[\w-]{8,64}$/.test(requestId)) throw new Error("กรุณาโหลดหน้าใหม่แล้วลองอีกครั้ง");
    const amount = numberIn(b.amountSatang, "ยอดเงิน", 1, 50_000_000);
    const { start, end } = bangkokMonthRange(month);
    if (!validDay(paidDate)) throw new Error("วันที่จ่ายไม่ถูกต้อง");
    if (paidDate > bangkokTodayStr()) throw new Error("บันทึกวันที่จ่ายล่วงหน้าไม่ได้");
    if (paidDate.slice(0, 7) < month) throw new Error("วันที่จ่ายอยู่ก่อนเดือนนี้ กรุณาเลือกเดือนให้ตรงก่อน");
    if (b.kind !== "ADVANCE" && b.kind !== "SALARY") throw new Error("กรุณาเลือกประเภทการจ่าย");
    if (b.paymentMethod !== "CASH" && b.paymentMethod !== "TRANSFER") throw new Error("กรุณาเลือกวิธีจ่าย");
    const note = String(b.note ?? "").trim().slice(0, 200);

    const sourceKey = `staff-pay:${requestId}`;
    const result = await prisma.$transaction(async tx => {
      // A repeated tap or a retry after a lost reply must not record the money twice.
      await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${sourceKey}))::text`;
      const paidAt = new Date(paidDate + "T12:00:00+07:00");
      const date = new Date(salaryBookDate(month, paidDate) + "T12:00:00Z");
      const description = b.kind === "ADVANCE" ? "เบิกล่วงหน้า" : "จ่ายเงินเดือน";
      const done = await tx.expense.findUnique({ where: { sourceKey }, include: { items: { select: { description: true } } } });
      if (done) {
        const same = done.status === "CONFIRMED" && done.totalAmount === amount && done.paymentMethod === b.paymentMethod
          && done.paidAt?.getTime() === paidAt.getTime() && done.date.getTime() === date.getTime()
          && done.items.some(i => i.description === description);
        if (!same) throw new Error(`รายการนี้บันทึกไปแล้ว ฿${(done.totalAmount / 100).toLocaleString("th-TH")} กรุณาโหลดหน้าใหม่ แล้วแก้ที่รายการเดิม`);
        return done;
      }

      const ids = await personRowIds(id, tx);
      const main = await mainRowOf(ids, tx);
      if (!main) throw new Error("ไม่พบพนักงาน");
      // Book it at the branch they worked most that month.
      const shifts = await tx.staffShift.groupBy({
        by: ["staffId"], where: { staffId: { in: ids }, date: { gte: start, lte: end } }, _count: true,
      });
      const top = shifts.sort((x, y) => y._count - x._count)[0]?.staffId ?? main.id;
      const row = await tx.staff.findUniqueOrThrow({ where: { id: top }, select: { id: true, branchId: true } });
      // Payee details (legal name, tax ID) may sit on another branch row: use the most complete record.
      const payees = await tx.vendor.findMany({ where: { staffId: { in: ids } } });
      const score = (v: (typeof payees)[number]) => Number(!!v.taxId) * 4 + Number(!!v.legalName) * 2 + Number(v.staffId === row.id);
      const payee = payees.sort((x, y) => score(y) - score(x))[0]
        ?? await tx.vendor.create({ data: { staffId: row.id, name: main.name, type: "EMPLOYEE" } });
      // Same wording as every other salary row: "เงินเดือน ธันวาคม 2026".
      const monthName = start.toLocaleDateString("th-TH", { month: "long", timeZone: "UTC" });
      const expense = await tx.expense.create({
        data: {
          sourceKey, branchId: row.branchId, category: "salary", status: "CONFIRMED",
          vendorId: payee.id, vendor: payee.legalName || payee.name, payeeSnapshot: jsonSnapshot(payee),
          date, paidAt,
          paymentMethod: b.paymentMethod,
          totalAmount: amount, vatMode: "NONE", vatAmount: 0,
          notes: [`เงินเดือน ${monthName} ${month.slice(0, 4)}`, description, main.name, note].filter(Boolean).join(" · "),
          items: { create: [{ description, quantity: 1, unitPrice: amount, totalPrice: amount }] },
        },
      });
      await tx.financeAudit.create({
        data: { entity: "EXPENSE", recordId: expense.id, action: "CREATE", actor: gate.username, after: jsonSnapshot(expense) },
      });
      return { id: expense.id };
    });
    return Response.json({ ok: true, expenseId: result.id }, { status: 201 });
  } catch (e) {
    return Response.json({ error: e instanceof Error ? e.message : "บันทึกไม่สำเร็จ" }, { status: 400 });
  }
}
