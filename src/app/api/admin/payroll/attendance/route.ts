import { requireOwner } from "@/lib/admin-auth";
import { attendanceLog } from "@/lib/attendance-log";
import { csvText } from "@/lib/finance-math";

const hm = (iso: string | null | undefined) =>
  iso ? new Date(Date.parse(iso) + 7 * 3600000).toISOString().slice(11, 16) : "";

/** Actual clock-in/out vs the planned shift. JSON by default, `format=csv` for a spreadsheet. */
export async function GET(request: Request) {
  const gate = await requireOwner().catch((e: unknown) => e as Response);
  if (gate instanceof Response) return gate;
  try {
    const sp = new URL(request.url).searchParams;
    const data = await attendanceLog(sp);
    if (sp.get("format") !== "csv") return Response.json(data);
    const rows: unknown[][] = [[
      "วันที่", "รหัสพนักงาน", "พนักงาน", "สาขา", "กะเริ่ม", "กะเลิก",
      "เข้าจริง", "ออกจริง", "ที่มาเวลา", "เวลาที่นับ เข้า", "เวลาที่นับ ออก", "นาทีที่นับ",
      "มาก่อนกะ (นาที)", "สาย (นาที)", "ออกเกินกะ (นาที)", "นับเกินกะ (นาที)", "ออกก่อนกะ (นาที)",
      "OT (ชม.)", "OT กำหนดเอง", "สถานะจ่าย", "หมายเหตุ", "OT วันหยุด",
    ]];
    for (const r of data.rows) {
      const [s, e] = r.shift ? r.shift.split("–") : ["", ""];
      const c = r.counted;
      rows.push([
        r.date, r.staffId, r.name, data.branch, s, e,
        hm(r.clockIn), hm(r.clockOut), r.source ?? "",
        hm(c?.countedIn), hm(c?.countedOut), c?.countedMinutes ?? "",
        c?.earlyMinutes ?? "", c?.lateMinutes ?? "", c?.overMinutes ?? "", c?.overCountedMinutes ?? "", c?.leftEarlyMinutes ?? "",
        r.otHours ?? "", r.otManual ? "ใช่" : "", r.status === "PAID" ? "จ่ายแล้ว" : "รอจ่าย", r.flag, r.holidayOt ? "ใช่" : "",
      ]);
    }
    return new Response(csvText(rows), {
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="attendance-${data.range.from}-${data.range.to}.csv"`,
      },
    });
  } catch (e) {
    return Response.json({ error: e instanceof Error ? e.message : "โหลดไม่สำเร็จ" }, { status: 400 });
  }
}
