"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Trash2 } from "lucide-react";
import type { StaffProfileData } from "@/lib/staff-profile";
import { nextDay } from "@/lib/staff-status";
import { BORDER, MUTED, PRIMARY, SOFT, TEXT, WARN, dateTh, hm, inputCls, send } from "./ui";

const HEAD = ["จ", "อ", "พ", "พฤ", "ศ", "ส", "อา"];

/** Month of planned shifts; tap a day to see it and (today onwards) change it. */
export default function ShiftCalendar({ d }: { d: StaffProfileData }) {
  const router = useRouter();
  const [sel, setSel] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  // Default to the branch they are planned at most this month.
  const uses = (id: string) => d.shifts.filter(s => s.staffId === id).length;
  const home = [...d.rows].sort((a, b) => uses(b.id) - uses(a.id))[0]?.id ?? "";
  const [rowId, setRowId] = useState(home);
  const [start, setStart] = useState("10:00");
  const [end, setEnd] = useState("20:00");

  const first = d.month + "-01";
  const days: string[] = [];
  for (let x = first; x.startsWith(d.month); x = nextDay(x)) days.push(x);
  const pad = (new Date(first + "T12:00:00Z").getUTCDay() + 6) % 7;
  const shiftsOn = (x: string) => d.shifts.filter(s => s.date === x);
  const logsOn = (x: string) => d.logs.filter(l => l.date === x);
  const multi = d.rows.length > 1;

  const mark = (x: string): string | null => {
    const l = logsOn(x);
    if (!l.length) return null;
    if (l.some(r => r.flag === "ไม่ได้ลงเวลา" || r.flag === "ลืมสแกนออก")) return "#D92D20";
    if (l.some(r => r.counted?.lateMinutes)) return "#E0A100";
    return l.some(r => r.clockIn) ? "#22A35A" : null;
  };

  const pick = (x: string) => {
    setErr("");
    if (sel === x) { setSel(null); return; }
    const s = shiftsOn(x)[0];
    if (s) { setRowId(d.rows.some(r => r.id === s.staffId) ? s.staffId : home); setStart(s.startTime); setEnd(s.endTime); }
    setSel(x);
  };
  const act = async (url: string, method: string, body?: unknown) => {
    setBusy(true); setErr("");
    const e = await send(url, method, body);
    setBusy(false);
    if (e) { setErr(e); return; }
    router.refresh();
  };
  const st = { borderColor: BORDER, color: TEXT };

  return (
    <section className="rounded-2xl bg-white p-3 @4xl:p-4" style={{ border: `1px solid ${BORDER}` }}>
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 mb-3 px-1">
        <h3 className="font-semibold">กะการทำงาน</h3>
        <p className="flex gap-3 text-xs" style={{ color: MUTED }}>
          {[["#22A35A", "ปกติ"], ["#E0A100", "สาย"], ["#D92D20", "เวลาไม่ครบ"]].map(([c, t]) => (
            <span key={t} className="inline-flex items-center gap-1"><span className="w-2 h-2 rounded-full" style={{ background: c }} />{t}</span>
          ))}
        </p>
      </div>
      <div className="grid grid-cols-7 gap-1">
        {HEAD.map(h => <span key={h} className="text-center text-xs pb-1" style={{ color: MUTED }}>{h}</span>)}
        {Array.from({ length: pad }, (_, i) => <span key={`p${i}`} />)}
        {days.map(x => {
          const s = shiftsOn(x), dot = mark(x), today = x === d.today, on = sel === x;
          return (
            <button key={x} onClick={() => pick(x)} aria-pressed={on}
              aria-label={`${dateTh(x)} ${s.length ? s.map(v => `${v.startTime}–${v.endTime} ${v.branch}`).join(", ") : "ไม่มีกะ"}`}
              className="min-w-0 rounded-lg p-1 @2xl:p-1.5 text-left min-h-16 flex flex-col"
              style={{ background: s.length ? SOFT : "white", border: `1.5px solid ${on ? PRIMARY : today ? "#C98F86" : s.length ? "#F3E3D8" : "#F5EFE9"}` }}>
              <span className="flex items-center justify-between w-full text-xs">
                <span className={today ? "font-bold" : ""} style={{ color: today ? PRIMARY : MUTED }}>{Number(x.slice(8))}</span>
                {dot && <span className="w-2 h-2 rounded-full" style={{ background: dot }} />}
              </span>
              {s.slice(0, 2).map(v => (
                <span key={v.id} className="block w-full text-[11px] leading-tight tabular-nums mt-0.5" style={{ color: TEXT }}>
                  <span className="@2xl:hidden">{v.startTime}<br />{v.endTime}</span>
                  <span className="hidden @2xl:block">{v.startTime}–{v.endTime}</span>
                  {multi && <span className="hidden @2xl:block truncate" style={{ color: MUTED }}>{v.branch}</span>}
                </span>
              ))}
              {s.length > 2 && <span className="text-[11px]" style={{ color: MUTED }}>+{s.length - 2}</span>}
            </button>
          );
        })}
      </div>

      {sel && (
        <div className="mt-3 p-3 rounded-xl" style={{ background: SOFT }}>
          <p className="font-medium text-sm mb-1">{dateTh(sel, { weekday: "long", day: "numeric", month: "long" })}</p>
          {shiftsOn(sel).length === 0 && <p className="text-sm" style={{ color: MUTED }}>ไม่มีกะ</p>}
          {shiftsOn(sel).map(s => (
            <div key={s.id} className="flex items-center justify-between text-sm tabular-nums min-h-9">
              <span>กะ {s.startTime}–{s.endTime} <span style={{ color: MUTED }}>{s.branch}</span></span>
              {sel >= d.today && (
                <button disabled={busy} aria-label={`ลบกะ ${s.startTime}–${s.endTime}`} className="p-2 disabled:opacity-50" style={{ color: WARN }}
                  onClick={() => { if (confirm(`ลบกะ ${s.startTime}–${s.endTime} ${s.branch}?`)) act(`/api/admin/staff/${s.staffId}/shifts/${s.id}`, "DELETE"); }}>
                  <Trash2 className="w-4 h-4" />
                </button>
              )}
            </div>
          ))}
          {logsOn(sel).filter(l => l.clockIn).map(l => (
            <p key={l.staffId} className="text-sm tabular-nums">เข้าจริง {hm(l.clockIn)} · ออกจริง {hm(l.clockOut)} <span style={{ color: MUTED }}>{l.branch}</span></p>
          ))}
          {sel >= d.today && d.rows.length > 0 ? (
            <form className="mt-2 pt-3 border-t flex flex-wrap items-end gap-2" style={{ borderColor: BORDER }}
              onSubmit={e => { e.preventDefault(); if (start >= end) { setErr("เวลาเลิกต้องหลังเวลาเริ่ม"); return; } act(`/api/admin/staff/${rowId}/shifts`, "POST", { date: sel, startTime: start, endTime: end }); }}>
              {multi && (
                <label className="text-xs w-full @2xl:w-40" style={{ color: MUTED }}>สาขา
                  <select value={rowId} onChange={e => setRowId(e.target.value)} className={`${inputCls} mt-1`} style={st}>
                    {d.rows.map(r => <option key={r.id} value={r.id}>{r.branch}</option>)}
                  </select>
                </label>
              )}
              <label className="text-xs flex-1 @2xl:flex-none @2xl:w-32" style={{ color: MUTED }}>เริ่ม
                <input type="time" required value={start} onChange={e => setStart(e.target.value)} className={`${inputCls} mt-1`} style={st} />
              </label>
              <label className="text-xs flex-1 @2xl:flex-none @2xl:w-32" style={{ color: MUTED }}>เลิก
                <input type="time" required value={end} onChange={e => setEnd(e.target.value)} className={`${inputCls} mt-1`} style={st} />
              </label>
              <button disabled={busy} className="h-10 px-4 rounded-xl text-sm font-medium text-white disabled:opacity-50 w-full @2xl:w-auto" style={{ background: PRIMARY }}>
                {busy ? "กำลังบันทึก…" : shiftsOn(sel).length ? "บันทึกกะ" : "เพิ่มกะ"}
              </button>
              <p className="text-xs w-full" style={{ color: MUTED }}>กะที่เวลาทับกันในสาขาเดียวกันจะถูกแทนที่</p>
            </form>
          ) : (
            <p className="text-xs mt-2" style={{ color: MUTED }}>วันที่ผ่านแล้วแก้ได้ที่หน้าตารางงาน</p>
          )}
          {err && <p role="alert" className="text-sm mt-2" style={{ color: WARN }}>{err}</p>}
        </div>
      )}
    </section>
  );
}
