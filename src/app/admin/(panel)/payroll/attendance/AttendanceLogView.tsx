import { notFound } from "next/navigation";
import { getCurrentAdmin } from "@/lib/admin-auth";
import { getCachedBranches } from "@/lib/branches-cache";
import { attendanceLog, type AttendanceLogRow } from "@/lib/attendance-log";
import { bangkokTodayStr } from "@/lib/payroll";
import { OT_BLOCK_MINUTES, OT_GRACE_MINUTES } from "@/lib/finance-math";
import ClockEditor from "@/components/staff/ClockEditor";
import css from "@/components/Finance.module.css";

const hm = (iso: string | null) =>
  iso ? new Date(Date.parse(iso) + 7 * 3600000).toISOString().slice(11, 16) : "—";
const dayLabel = (ymd: string) =>
  new Date(ymd + "T12:00:00Z").toLocaleDateString("th-TH", {
    timeZone: "UTC", weekday: "short", day: "numeric", month: "short",
  });
const hrs = (h: number) => (Number.isInteger(h) ? `${h}` : h.toFixed(1));

function notes(r: AttendanceLogRow): string[] {
  const c = r.counted;
  if (!c) return [];
  const n: string[] = [];
  if (c.earlyMinutes > 0) n.push(`มาก่อน ${c.earlyMinutes} น.`);
  if (c.lateMinutes > 0) n.push(`สาย ${c.lateMinutes} น.`);
  if (c.overMinutes > 0)
    n.push(
      c.basis !== "SHIFT" ? `เกินกะ ${c.overMinutes} น.`
      : c.overCountedMinutes ? `เกินกะ ${c.overMinutes} → นับ ${c.overCountedMinutes} น.`
      : `เกินกะ ${c.overMinutes} น. (นับตามกะ)`,
    );
  if (c.leftEarlyMinutes > 0) n.push(`ออกก่อน ${c.leftEarlyMinutes} น.`);
  return n;
}

/**
 * Actual clock-in/out next to the planned shift, with the times payroll counts.
 * Shared by /admin/payroll/attendance and /admin/m/payroll/attendance.
 */
export default async function AttendanceLogView({
  searchParams,
  basePath,
}: {
  searchParams: Promise<Record<string, string | undefined>>;
  basePath: string;
}) {
  const admin = await getCurrentAdmin();
  if (admin?.role !== "OWNER") notFound();
  const sp = await searchParams;
  const branches = await getCachedBranches();
  const today = bangkokTodayStr();
  const branchId = sp.branchId && branches.some((b) => b.id === sp.branchId) ? sp.branchId : (branches[0]?.id ?? "");
  const from = sp.from || today.slice(0, 7) + "-01";
  const to = sp.to || today;
  const query = new URLSearchParams({ branchId, from, to, ...(sp.staffId ? { staffId: sp.staffId } : {}) });

  let data;
  try {
    data = await attendanceLog(query);
  } catch (e) {
    return (
      <main className={css.page}>
        <p>{e instanceof Error ? e.message : "โหลดตารางไม่สำเร็จ"}</p>
      </main>
    );
  }

  return (
    <main className={`${css.page} ${css.report}`}>
      <h1>เวลาเข้า–ออกเทียบกะ</h1>
      <form method="get" action={basePath} className={`${css.fields} ${css.screenOnly}`}>
        <label>
          สาขา
          <select name="branchId" defaultValue={branchId}>
            {branches.map((b) => (
              <option key={b.id} value={b.id}>{b.name}</option>
            ))}
          </select>
        </label>
        <label>
          ตั้งแต่
          <input type="date" name="from" defaultValue={from} max={today} />
        </label>
        <label>
          ถึง
          <input type="date" name="to" defaultValue={to} max={today} />
        </label>
        <label>
          &nbsp;
          <button type="submit">ดูตาราง</button>
        </label>
      </form>
      <p className={css.muted}>
        {data.branch} · {data.range.from} ถึง {data.range.to} · นับเวลาตามกะ: มาก่อนกะนับตั้งแต่เวลากะ ·
        ออกเกินกะไม่เกิน {OT_GRACE_MINUTES} นาทีนับตามกะ · เกินกว่านั้นนับเพิ่มทีละ {OT_BLOCK_MINUTES} นาที
      </p>
      <div className={`${css.toolbar} ${css.screenOnly}`}>
        <a className={css.link} href={`/api/admin/payroll/attendance?${query}&format=csv`}>
          ดาวน์โหลด CSV
        </a>
      </div>

      {data.people.length > 0 && (
        <div className={css.tableWrap}>
          <table className={css.table}>
            <thead>
              <tr>
                <th>พนักงาน</th>
                <th>วันลงเวลา</th>
                <th>สาย</th>
                <th>ขาดลงเวลา</th>
                <th>OT รวม</th>
              </tr>
            </thead>
            <tbody>
              {data.people.map((p) => (
                <tr key={p.staffId}>
                  <td>{p.name}</td>
                  <td>{p.days} วัน</td>
                  <td>{p.lateDays ? `${p.lateDays} ครั้ง · ${p.lateMinutes} นาที` : "—"}</td>
                  <td>{p.missing || "—"}</td>
                  <td>{hrs(p.otHours)} ชม.</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <div className={css.tableWrap} style={{ marginTop: 20 }}>
        <table className={css.table}>
          <thead>
            <tr>
              <th>วันที่ / พนักงาน</th>
              <th>กะ</th>
              <th>เข้า–ออกจริง</th>
              <th>เวลาที่นับ</th>
              <th>OT</th>
            </tr>
          </thead>
          <tbody>
            {data.rows.map((r) => (
              <tr key={`${r.staffId}|${r.date}`}>
                <td>
                  {dayLabel(r.date)}
                  <br />
                  <b>{r.name}</b>
                </td>
                <td>{r.shift ?? "ไม่มีกะ"}</td>
                <td>
                  {r.clockIn ? `${hm(r.clockIn)}–${r.clockOut ? hm(r.clockOut) : "?"}` : "—"}
                  {r.source && <p className={css.muted}>{r.source === "QR" ? "สแกน QR" : r.source}</p>}
                  {r.flag && (
                    <p style={{ color: r.flag === "กำลังทำงาน" ? "#15803D" : "#B42318", fontSize: 13, fontWeight: 600 }}>
                      {r.flag}
                    </p>
                  )}
                  {r.status !== "PAID" && <ClockEditor target={{ staffId: r.staffId, date: r.date, clockIn: r.clockIn, clockOut: r.clockOut }} today={today} />}
                </td>
                <td>
                  {r.counted ? `${hm(r.counted.countedIn)}–${hm(r.counted.countedOut)}` : "—"}
                  {notes(r).length > 0 && <p className={css.muted}>{notes(r).join(" · ")}</p>}
                </td>
                <td>
                  {r.otHours == null ? "—" : `${hrs(r.otHours)} ชม.`}
                  {(r.clockIn || r.status === "PAID") && (
                    <p className={css.muted}>
                      {r.status === "PAID" ? "จ่ายแล้ว" : "รอจ่าย"}
                      {r.otManual ? " · กำหนดเอง" : ""}
                      {r.holidayOt ? " · OT วันหยุด" : ""}
                    </p>
                  )}
                </td>
              </tr>
            ))}
            {!data.rows.length && (
              <tr>
                <td colSpan={5}>ไม่มีกะหรือการลงเวลาในช่วงนี้</td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </main>
  );
}
