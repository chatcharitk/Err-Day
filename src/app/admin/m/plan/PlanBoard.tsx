"use client";

import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ChevronLeft, ChevronRight, Copy, RefreshCw, X } from "lucide-react";
import { branchShortName } from "@/lib/branch-display";
import {
  PLAN_DURATIONS, PLAN_PEOPLE, PLAN_VIEWS, buildBoard, earliestStart, freeShare, freeStarts, hhmm, hits, onlineOpen, rangesText, sideBySide, startWindows,
  type Board, type FreeStart, type Lane, type PlanBooking, type PlanDay, type PlanView, type Span,
} from "@/lib/plan-board";
import ScheduleTabs from "../ScheduleTabs";

const PRIMARY = "#8B1D24", TEXT = "#3B2A24", MUTED = "#7F6456", BORDER = "#E8D8CC";
const GREEN = "#166534", GREEN_BG = "#E3F6EA", GREEN_LINE = "#86D5A5", AMBER = "#92400E", AMBER_BG = "#FEF3C7", RED = "#991B1B", RED_BG = "#FCE9E9";

const DOW = ["อา", "จ", "อ", "พ", "พฤ", "ศ", "ส"];
const dowOf = (d: string) => new Date(`${d}T12:00:00Z`).getUTCDay();
const dayNo = (d: string) => Number(d.slice(8));
const longDay = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString("th-TH", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });
const lengthText = (m: number) => (m < 60 ? `${m} น.` : `${Math.floor(m / 60)} ชม.${m % 60 ? ` ${m % 60} น.` : ""}`);
const DUR_LABEL: Record<number, string> = { 45: "45 น.", 60: "1 ชม.", 90: "1.5 ชม.", 180: "3 ชม." };

/** Colour for "n stylists free" when `people` customers come together: amber = just enough. */
const tone = (n: number, people: number) => n >= people + 2 ? { background: "#7FCB9C", color: "#0B4524" } : n === people + 1 ? { background: "#BDE8CC", color: GREEN }
  : n === people ? { background: AMBER_BG, color: AMBER } : { background: RED_BG, color: RED };

function Segmented<T extends string | number>({ value, options, onPick, label }: {
  value: T; options: readonly (readonly [T, string])[]; onPick: (v: T) => void; label: string;
}) {
  return (
    <div role="group" aria-label={label} className="flex gap-0.5 rounded-xl p-1" style={{ background: "#F3E9E2" }}>
      {options.map(([v, l]) => (
        <button key={v} type="button" aria-pressed={v === value} onClick={() => onPick(v)}
          className="flex-1 rounded-lg py-2 text-[13px] whitespace-nowrap"
          style={v === value ? { background: "white", color: PRIMARY, fontWeight: 700, boxShadow: "0 1px 3px rgba(0,0,0,.12)" } : { color: TEXT, fontWeight: 500 }}>
          {l}
        </button>
      ))}
    </div>
  );
}

/** The times and stylists offered in the booking sheet; `within` = the green box it was opened from. */
interface SheetState { t: number; laneIds: string[]; within: (Span & { laneId: string }) | null }

interface Props {
  branches: { id: string; name: string }[];
  branchId: string;
  days: PlanDay[];
  prevFrom: string | null;
  nextFrom: string;
  today: string;
  /** Bangkok minutes since midnight when the page was made. */
  serverNow: number;
  initial: { date: string; view: PlanView; dur: number; people: number };
}

export default function PlanBoard({ branches, branchId, days, prevFrom, nextFrom, today: serverToday, serverNow, initial }: Props) {
  const router = useRouter();
  const [refreshing, startRefresh] = useTransition();
  const [date, setDate] = useState(initial.date);
  const [view, setView] = useState<PlanView>(initial.view);
  const [dur, setDur] = useState(initial.dur);
  const [people, setPeople] = useState(initial.people);
  const [sheet, setSheet] = useState<SheetState | null>(null);
  const [toast, setToast] = useState("");
  const [copyFallback, setCopyFallback] = useState("");
  const tabsRef = useRef<HTMLDivElement>(null);

  // Bangkok time, kept current while the page stays open; coming back to the app reloads the queue.
  const [clock, setClock] = useState({ today: serverToday, now: serverNow });
  useEffect(() => {
    const tick = () => {
      const iso = new Date(Date.now() + 7 * 3_600_000).toISOString();
      setClock({ today: iso.slice(0, 10), now: Number(iso.slice(11, 13)) * 60 + Number(iso.slice(14, 16)) });
    };
    tick();
    const timer = setInterval(tick, 60_000);
    const back = () => { if (document.visibilityState === "visible") { tick(); router.refresh(); } };
    document.addEventListener("visibilitychange", back);
    return () => { clearInterval(timer); document.removeEventListener("visibilitychange", back); };
  }, [router]);
  const { today, now } = clock;

  // Keep the choices in the address, so coming back from a booking restores them.
  useEffect(() => {
    const q = new URLSearchParams({ branchId, from: days[0].date, date, view, dur: String(dur), people: String(people) });
    window.history.replaceState(null, "", `/admin/m/plan?${q}`);
  }, [branchId, days, date, view, dur, people]);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(""), 2400);
    return () => clearTimeout(t);
  }, [toast]);

  const boards = useMemo(() => days.map(buildBoard), [days]);
  const week = useMemo(() => days.map((day, i) => {
    const earliest = earliestStart(day.date, today, now);
    const all = freeStarts(day, boards[i], dur, earliest);
    return { day, board: boards[i], earliest, all, starts: all.filter((s) => s.count >= people), share: freeShare(day, boards[i], earliest) };
  }), [days, boards, dur, people, today, now]);
  const current = week.find((w) => w.day.date === date) ?? week[0];
  const { day, board, all, starts, earliest } = current;
  const most = Math.max(0, ...all.map((s) => s.count)); // largest group this day can still take at once
  const tooFew = people > 1 ? `ว่างไม่ถึง ${people} คน` : "เต็ม";

  const past = day.date < today, isToday = day.date === today;
  const passed = (h: number) => past || (isToday && (h + 1) * 60 <= now);
  const hours = Array.from({ length: Math.ceil(day.close / 60) - Math.floor(day.open / 60) }, (_, i) => Math.floor(day.open / 60) + i)
    .filter((h) => !isToday || !passed(h));
  const maxIn = (list: FreeStart[], h: number) => Math.max(0, ...list.filter((s) => Math.floor(s.t / 60) === h).map((s) => s.count));
  const noRoster = day.staff.length === 0;
  // Leftover bookings worth showing: on today's board, only those still ahead.
  const over = isToday && !noRoster ? board.over.filter((b) => b.z > now) : board.over;
  const overAhead = noRoster || past ? [] : over;

  const openAt = (t: number, within: SheetState["within"] = null) => setSheet({ t, laneIds: within ? [within.laneId] : [], within });
  const jump = (h: number) => {
    const el = document.getElementById(`plan-h${h}`);
    if (!el) return;
    const top = el.getBoundingClientRect().top + window.scrollY - (tabsRef.current?.offsetHeight ?? 0) - 6;
    window.scrollTo({ top, behavior: "smooth" });
  };
  const copyFree = async () => {
    const open = starts.filter((s) => onlineOpen(day, dur, s.t, today, now, people)).map((s) => s.t);
    if (!open.length) { setToast(people > 1 ? `ไม่มีเวลาที่จองออนไลน์ได้พร้อมกัน ${people} คน` : "ไม่มีเวลาที่ลูกค้าจองออนไลน์ได้"); return; }
    const branch = branchShortName(branches.find((b) => b.id === branchId)?.name ?? "");
    const text = `${longDay(day.date)} สาขา${branch}${people > 1 ? ` มาพร้อมกัน ${people} คน` : ""} เริ่มทำได้เวลา ${rangesText(open)} ค่ะ`;
    try { await navigator.clipboard.writeText(text); setToast("คัดลอกแล้ว วางในแชทได้เลย"); }
    catch { setCopyFallback(text); }
  };

  return (
    <main className="pb-16" style={{ color: TEXT, background: "#FBF6F2", minHeight: "100dvh" }}>
      <header className="bg-white px-3 pt-3 pb-3 space-y-2.5" style={{ borderBottom: `1px solid ${BORDER}` }}>
        <div className="flex items-center gap-2">
          <div className="flex-1"><ScheduleTabs active="plan" branchId={branchId} date={date} /></div>
          <button type="button" aria-label="รีเฟรช" disabled={refreshing} onClick={() => startRefresh(() => router.refresh())}
            className="w-10 h-10 rounded-full flex items-center justify-center"><RefreshCw size={17} className={refreshing ? "animate-spin" : ""} /></button>
        </div>
        {branches.length > 1 && (
          <div className="grid gap-1.5" style={{ gridTemplateColumns: `repeat(${branches.length}, minmax(0, 1fr))` }}>
            {branches.map((b) => (
              <Link key={b.id} replace prefetch={false} aria-current={b.id === branchId ? "true" : undefined}
                href={`/admin/m/plan?branchId=${b.id}&from=${days[0].date}&date=${date}&view=${view}&dur=${dur}&people=${people}`}
                onClick={() => { try { localStorage.setItem("admin_m_branch", b.id); } catch { /* ignore */ } }}
                className="rounded-xl px-1.5 py-2 text-sm font-medium text-center truncate"
                style={b.id === branchId ? { background: PRIMARY, color: "white", border: `1px solid ${PRIMARY}` } : { background: "#FFF8F4", border: `1px solid ${BORDER}` }}>
                {branchShortName(b.name)}
              </Link>
            ))}
          </div>
        )}
        <div className="flex items-stretch gap-1">
          {prevFrom && (
            <Link replace prefetch={false} aria-label="สัปดาห์ก่อน" className="flex items-center"
              href={`/admin/m/plan?branchId=${branchId}&from=${prevFrom}&view=${view}&dur=${dur}&people=${people}`}><ChevronLeft size={18} /></Link>
          )}
          {week.map(({ day: d, share }) => {
            const on = d.date === day.date;
            return (
              <button key={d.date} type="button" aria-pressed={on} onClick={() => setDate(d.date)}
                className="flex-1 min-w-0 rounded-xl py-1.5 text-center"
                style={{ background: on ? PRIMARY : "white", color: on ? "white" : TEXT, border: `1px solid ${on || d.date === today ? PRIMARY : BORDER}` }}>
                <span className="block text-[11px] opacity-80">{d.date === today ? "วันนี้" : DOW[dowOf(d.date)]}</span>
                <span className="block text-base font-bold leading-tight">{dayNo(d.date)}</span>
                <span className="block h-1.5 rounded-full mx-1.5 mt-1 overflow-hidden" role="img"
                  aria-label={share == null ? "ไม่มีข้อมูลเวลาว่าง" : `ว่าง ${share}%`}
                  style={{ background: on ? "rgba(255,255,255,.35)" : "#EBDDD3" }}>
                  <span className="block h-full" style={{ width: `${share ?? 0}%`, background: on ? "#A7F3C5" : "#35A566" }} />
                </span>
              </button>
            );
          })}
          <Link replace prefetch={false} aria-label="สัปดาห์ถัดไป" className="flex items-center"
            href={`/admin/m/plan?branchId=${branchId}&from=${nextFrom}&view=${view}&dur=${dur}&people=${people}`}><ChevronRight size={18} /></Link>
        </div>
        <p className="text-xs" style={{ color: MUTED }}>แถบเขียว = เวลาว่างของวันนั้น</p>
      </header>

      <section className="mx-3 mt-3 rounded-2xl bg-white p-3" style={{ border: `1px solid ${BORDER}` }}>
        <div className="flex justify-between items-baseline gap-2">
          <h1 className="text-[17px] font-semibold">{longDay(day.date)}</h1>
          <span className="text-[13px] whitespace-nowrap" style={{ color: MUTED }}>{day.bookings.length} นัด · ช่าง {day.staff.length}</span>
        </div>
        {noRoster ? (
          <p className="mt-2 rounded-xl px-3 py-2.5 text-sm" style={{ background: AMBER_BG, color: AMBER }}>
            ยังไม่ได้ลงตารางงานช่างของวันนี้ เลยบอกช่วงว่างไม่ได้ ·{" "}
            <Link href={`/admin/m/shifts?branchId=${branchId}&week=${day.date}`} className="underline font-semibold">ลงตารางงาน</Link>
          </p>
        ) : past ? <p className="mt-2 text-sm" style={{ color: MUTED }}>วันนี้ผ่านไปแล้ว</p> : (
          <>
            <p className="text-[13px] mt-2.5 mb-1.5" style={{ color: MUTED }}>ลูกค้ามาพร้อมกันกี่คน</p>
            <Segmented label="จำนวนลูกค้า" value={people} onPick={setPeople} options={PLAN_PEOPLE.map((n) => [n, `${n} คน`] as const)} />
            <p className="text-[13px] mt-2.5 mb-1.5" style={{ color: MUTED }}>{people > 1 ? "แต่ละคนใช้เวลาเท่าไหร่" : "ลูกค้าใช้เวลาเท่าไหร่"}</p>
            <Segmented label="เวลาที่ใช้" value={dur} onPick={setDur} options={PLAN_DURATIONS.map((d) => [d, DUR_LABEL[d]] as const)} />
            {starts[0] ? (
              <div className="mt-2.5 rounded-xl flex items-center justify-between gap-2 pl-3 pr-2 py-2" style={{ background: GREEN_BG, color: GREEN }}>
                <span className="text-sm">ว่างเร็วสุด <b className="text-lg">{hhmm(starts[0].t)}</b> · ช่าง {starts[0].count} คน</span>
                <button type="button" onClick={() => openAt(starts[0].t)} className="rounded-lg px-3.5 py-2.5 text-sm font-semibold text-white whitespace-nowrap" style={{ background: GREEN }}>จองเวลานี้</button>
              </div>
            ) : (
              <p className="mt-2.5 rounded-xl px-3 py-2.5 text-sm" style={{ background: RED_BG, color: RED }}>
                {people > 1 ? <>ไม่มีช่วงที่ช่างว่างพร้อมกัน {people} คน{most > 0 && ` · วันนี้รับพร้อมกันได้มากสุด ${most} คน`}</> : `ไม่มีช่วงว่างพอสำหรับ ${DUR_LABEL[dur]}`}
              </p>
            )}
            <div className="flex gap-0.5 mt-2.5">
              {hours.map((h) => {
                const n = maxIn(starts, h);
                return (
                  <button key={h} type="button" onClick={() => jump(h)} aria-label={`${h} นาฬิกา ${n ? `ว่าง ${n} คน` : tooFew}`} className="flex-1 min-w-0 text-center text-[11px]" style={{ color: MUTED }}>
                    {h}
                    <span className="flex items-center justify-center h-[34px] rounded-md mt-0.5 text-sm font-bold" style={tone(n, people)}>{n || <X size={13} strokeWidth={3} />}</span>
                  </button>
                );
              })}
            </div>
            <div className="flex justify-between items-center gap-2 mt-1">
              <span className="text-xs" style={{ color: MUTED }}>ตัวเลข = ช่างว่างกี่คน · <X size={11} strokeWidth={3} className="inline" style={{ color: RED }} /> = {people > 1 ? `ไม่ถึง ${people} คน` : "เต็ม"}</span>
              {starts.length > 0 && (
                <button type="button" onClick={copyFree} className="flex items-center gap-1 py-2 text-[13px] font-semibold whitespace-nowrap" style={{ color: PRIMARY }}><Copy size={13} /> คัดลอกเวลาว่าง</button>
              )}
            </div>
          </>
        )}
      </section>

      {overAhead.length > 0 && (
        <p className="mx-3 mt-2.5 rounded-xl px-3 py-2.5 text-sm font-medium" style={{ background: RED_BG, color: RED }}>
          คิวเกินจำนวนช่าง {overAhead.length} คิว: {overAhead.map((b) => `${hhmm(b.a)} ${b.customer}`).join(", ")}
        </p>
      )}

      <div ref={tabsRef} className="sticky top-0 z-10 px-3 pt-2.5 pb-2" style={{ background: "#FBF6F2" }}>
        <Segmented label="รูปแบบ" value={view} options={PLAN_VIEWS} onPick={setView} />
        {view === "grid" && !(noRoster && !day.bookings.length) && (
          <div className="flex mt-2 -mr-1" style={{ paddingLeft: 32 }}>
            {board.lanes.map((l) => (
              <div key={l.id} className="flex-1 min-w-0 text-center text-[13px] font-semibold truncate">{l.name}
                <small className="block text-[11px] font-normal truncate" style={{ color: MUTED }}>{l.shifts.map((s) => `${hhmm(s.a)}–${hhmm(s.z)}`).join(", ") || "ไม่มีกะ"}</small>
              </div>
            ))}
            {over.length > 0 && (
              <div className="flex-1 min-w-0 text-center text-[13px] font-semibold" style={{ color: noRoster ? AMBER : RED }}>{noRoster ? "คิว" : "เกิน"}
                <small className="block text-[11px] font-normal">{noRoster ? "ยังไม่มีช่าง" : "ไม่มีช่าง"}</small>
              </div>
            )}
          </div>
        )}
      </div>

      {view === "grid" && <Grid {...{ day, board, over, starts, dur, people, earliest, noRoster }} now={isToday ? now : null} onFree={openAt} />}

      {view === "hours" && (
        <div className="px-3">
          <p className="text-xs pb-2" style={{ color: MUTED }}>ปุ่มเส้นประ = ร้านรับได้ แต่ลูกค้าจองออนไลน์เองไม่ได้</p>
          {hours.map((h) => {
            const here = starts.filter((s) => Math.floor(s.t / 60) === h), n = maxIn(starts, h);
            const queue = day.bookings.filter((b) => Math.floor(b.a / 60) === h);
            return (
              <section key={h} id={`plan-h${h}`} className="py-2" style={{ borderTop: `1px solid ${BORDER}` }}>
                <div className="flex items-center gap-2 pb-1.5">
                  <b className="text-[15px] w-11">{hhmm(h * 60)}</b>
                  {!past && !noRoster && <span className="rounded-full px-2.5 py-0.5 text-xs font-bold" style={tone(n, people)}>{n ? `ว่าง ${n} คน` : tooFew}</span>}
                </div>
                {here.length > 0 && (
                  <div className="flex flex-wrap gap-1.5 pl-[52px] pb-2">
                    {here.map((s) => <TimeChip key={s.t} t={s.t} online={onlineOpen(day, dur, s.t, today, now, people)} onPick={() => openAt(s.t)} />)}
                  </div>
                )}
                {queue.map((b) => (
                  <Link key={b.id} href={`/admin/m/${b.id}`} prefetch={false} className="flex gap-2.5 rounded-xl bg-white px-3 py-2 mb-1.5" style={{ border: `1px solid ${BORDER}` }}>
                    <span className="w-11 shrink-0 text-sm font-bold leading-tight" style={{ color: PRIMARY }}>{hhmm(b.a)}<small className="block text-xs font-normal" style={{ color: MUTED }}>{hhmm(b.z)}</small></span>
                    <span className="min-w-0"><span className="block text-sm font-semibold truncate">{b.customer}</span>
                      <span className="block text-[13px]" style={{ color: MUTED }}>{b.service} · {b.staffId ? `ช่าง${b.staffName ?? ""}` : <span style={{ color: AMBER }}>ยังไม่ระบุช่าง</span>}</span></span>
                  </Link>
                ))}
              </section>
            );
          })}
          {hours.length === 0 && <p className="py-8 text-center text-sm" style={{ color: MUTED }}>วันนี้ร้านปิดแล้ว</p>}
        </div>
      )}

      {view === "week" && (
        <WeekMap week={week} dur={dur} people={people} today={today} now={now} onPick={(d, t) => { setDate(d); openAt(t); }} />
      )}

      {sheet && (
        <BookSheet {...{ sheet, day, starts, dur, people, board, today, now, branchId }} setDur={setDur} onChange={setSheet} onClose={() => setSheet(null)} />
      )}
      {copyFallback && (
        <Sheet title="ข้อความเวลาว่าง" onClose={() => setCopyFallback("")}><p className="mt-3 text-sm select-all">{copyFallback}</p></Sheet>
      )}
      {toast && <div role="status" className="fixed bottom-8 left-1/2 -translate-x-1/2 px-4 py-2 rounded-full text-sm text-white whitespace-nowrap z-[60]" style={{ background: TEXT }}>{toast}</div>}
    </main>
  );
}

function TimeChip({ t, online, selected, onPick }: { t: number; online: boolean; selected?: boolean; onPick: () => void }) {
  return (
    <button type="button" onClick={onPick} aria-pressed={selected} className="rounded-xl px-2.5 py-2 text-sm font-semibold min-w-[58px]"
      style={selected ? { background: PRIMARY, color: "white", border: `1px solid ${PRIMARY}` }
        : { background: online ? GREEN_BG : "white", color: GREEN, border: `1px ${online ? "solid" : "dashed"} ${GREEN_LINE}` }}>
      {hhmm(t)}
    </button>
  );
}

const PX = 1.05; // px per minute

function Grid({ day, board, over, starts, dur, people, earliest, noRoster, now, onFree }: {
  day: PlanDay; board: Board; over: PlanBooking[]; starts: FreeStart[]; dur: number; people: number; earliest: number; noRoster: boolean; now: number | null;
  onFree: (t: number, within: SheetState["within"]) => void;
}) {
  // Bookings may sit outside opening hours; today starts from the hour before now.
  const all = [...day.bookings, ...board.lanes.flatMap((l) => l.shifts)];
  let top = Math.floor(Math.min(day.open, ...all.map((x) => x.a)) / 60) * 60;
  const bottom = Math.max(day.close, ...all.map((x) => x.z));
  if (now != null) top = Math.min(Math.max(top, Math.floor(now / 60) * 60 - 60), bottom - 60);
  const visible = (x: Span) => x.z > top && x.a < bottom;
  const box = (x: Span) => {
    const a = Math.max(x.a, top), z = Math.min(x.z, bottom);
    return { top: (a - top) * PX + 1, height: Math.max(12, (z - a) * PX - 2) };
  };
  const height = (bottom - top) * PX;
  const hourMarks: number[] = [];
  for (let t = top; t < bottom; t += 60) hourMarks.push(t);
  const lines = hourMarks.map((t) => <div key={t} className="absolute inset-x-0 h-px" style={{ top: (t - top) * PX, background: "#F1E8E1" }} />);

  if (noRoster && !day.bookings.length) return <p className="py-8 text-center text-sm" style={{ color: MUTED }}>ยังไม่มีคิว</p>;

  const booking = (b: PlanBooking, col = 0, cols = 1) => (
    <Link key={b.id} href={`/admin/m/${b.id}`} prefetch={false} title={`${hhmm(b.a)}–${hhmm(b.z)} ${b.customer} · ${b.service}`}
      className="absolute rounded-md overflow-hidden px-1.5 py-0.5 text-[11px] leading-tight z-[2]"
      style={{
        ...box(b), left: `calc(${(col / cols) * 100}% + 2px)`, width: `calc(${100 / cols}% - 4px)`,
        ...(b.staffId ? { background: "#F6E3DE", borderLeft: `3px solid ${PRIMARY}` } : { background: "#FFF9EC", border: "1.5px dashed #C98A2B" }),
        opacity: now != null && b.z <= now ? 0.55 : 1,
      }}>
      <b className="block text-xs truncate">{b.customer}</b><span className="block truncate">{hhmm(b.a)} {b.service}</span>
    </Link>
  );

  /** Free stretches between this lane's bookings, split by shift. */
  const gaps = (l: Lane) => l.shifts.flatMap((s) => {
    const out: Span[] = [];
    let from = Math.max(s.a, top, earliest);
    for (const x of [...l.bookings, ...l.blocks, { a: s.z, z: s.z }].sort((p, q) => p.a - q.a)) {
      if (x.a > from) out.push({ a: from, z: Math.min(x.a, s.z) });
      from = Math.max(from, x.z);
    }
    return out.filter((g) => g.z > g.a);
  });

  // Several leftover bookings at once read better as one box with a count.
  const overGroups: (Span & { list: PlanBooking[] })[] = [];
  for (const b of over.filter(visible).sort((x, y) => x.a - y.a)) {
    const last = overGroups[overGroups.length - 1];
    if (last && b.a < last.z) { last.z = Math.max(last.z, b.z); last.list.push(b); } else overGroups.push({ a: b.a, z: b.z, list: [b] });
  }

  return (
    <>
      <p className="px-3 pb-2 text-xs" style={{ color: MUTED }}>สีเขียว = {people > 1 ? `ช่างว่างพร้อมกันครบ ${people} คน` : "จองได้"} แตะเพื่อจอง · กรอบเส้นประ = ยังไม่ระบุช่าง ระบบวางให้ชั่วคราว</p>
      <div className="relative flex pr-2">
        <div className="relative w-11 shrink-0" style={{ height }}>
          {hourMarks.map((t) => <span key={t} id={`plan-h${t / 60}`} className="absolute right-1.5 text-[11px]" style={{ top: (t - top) * PX, transform: t === top ? undefined : "translateY(-50%)", color: MUTED }}>{hhmm(t)}</span>)}
        </div>
        {board.lanes.map((l) => (
          <div key={l.id} className="relative flex-1 min-w-0" style={{ height, borderLeft: `1px solid ${BORDER}`, background: "#EAE2DC" }}>
            {l.shifts.filter(visible).map((s, i) => <div key={i} className="absolute inset-x-0 bg-white" style={{ top: (Math.max(s.a, top) - top) * PX, height: (s.z - Math.max(s.a, top)) * PX }} />)}
            {lines}
            {gaps(l).map((g) => {
              const ok = starts.filter((s) => s.t >= g.a && s.t + dur <= g.z && s.laneIds.includes(l.id)).map((s) => s.t);
              // One customer can use the whole gap; a group only the stretches where enough stylists are free together.
              const green = people === 1 ? (ok.length ? [g] : []) : startWindows(ok, dur);
              return green.length ? (
                <div key={g.a}>
                  <div className="absolute inset-x-0.5 rounded-md" style={{ ...box(g), background: "#F7F2EE" }} />
                  {green.map((w) => (
                    <button key={w.a} type="button" onClick={() => onFree(ok.find((t) => t >= w.a)!, { ...w, laneId: l.id })} aria-label={`${l.name} ว่าง ${hhmm(w.a)} ถึง ${hhmm(w.z)}`}
                      className="absolute inset-x-0.5 rounded-md flex flex-col items-center justify-center text-xs font-bold leading-tight"
                      style={{ ...box(w), background: GREEN_BG, border: `1px solid ${GREEN_LINE}`, color: GREEN }}>
                      ว่าง<small className="text-[11px] font-medium">{lengthText(w.z - w.a)}</small>
                    </button>
                  ))}
                </div>
              ) : (
                <div key={g.a} className="absolute inset-x-0.5 rounded-md flex items-center justify-center text-center text-[11px] leading-tight" style={{ ...box(g), background: "#F7F2EE", color: MUTED }}>
                  {people === 1 && g.z - g.a >= dur + 15 && board.over.some((b) => hits(g.a, g.z, b)) ? "กันไว้ให้คิวเกิน" : g.z - g.a >= 30 ? `ว่าง ${lengthText(g.z - g.a)}` : ""}
                </div>
              );
            })}
            {l.blocks.filter(visible).map((b) => (
              <div key={b.id} className="absolute inset-x-0.5 rounded-md overflow-hidden px-1.5 py-0.5 text-[11px] leading-tight z-[1]" style={{ ...box(b), background: AMBER_BG, color: AMBER }}>
                <b className="block">ปิดรับจอง</b>{b.reason || `${hhmm(b.a)}–${hhmm(b.z)}`}
              </div>
            ))}
            {sideBySide(l.bookings.filter(visible)).map(({ item, col, cols }) => booking(item, col, cols))}
          </div>
        ))}
        {over.length > 0 && (
          <div className="relative flex-1 min-w-0" style={{ height, borderLeft: `1px solid ${BORDER}`, background: noRoster ? "white" : RED_BG }}>
            {lines}
            {noRoster ? sideBySide(over.filter(visible)).map(({ item, col, cols }) => booking(item, col, cols))
              : overGroups.map((g) => g.list.length === 1 ? booking(g.list[0]) : (
                <div key={g.a} className="absolute inset-x-0.5 rounded-md bg-white px-1.5 py-0.5 text-[11px] leading-tight z-[2]" style={{ ...box(g), borderLeft: `3px solid ${RED}` }}><b className="block text-xs">{g.list.length} คิว</b>{hhmm(g.a)}–{hhmm(g.z)}</div>
              ))}
          </div>
        )}
        {now != null && now >= top && now <= bottom && <div className="absolute left-10 right-2 h-0.5 z-[5] pointer-events-none" style={{ top: (now - top) * PX, background: "#DC2626" }} />}
      </div>
    </>
  );
}

function WeekMap({ week, dur, people, today, now, onPick }: {
  week: { day: PlanDay; starts: FreeStart[] }[]; dur: number; people: number; today: string; now: number; onPick: (date: string, t: number) => void;
}) {
  const lo = Math.floor(Math.min(...week.map((w) => w.day.open)) / 60), hi = Math.ceil(Math.max(...week.map((w) => w.day.close)) / 60);
  return (
    <div className="px-2">
      <p className="px-1 pb-1 text-xs" style={{ color: MUTED }}>เลข = ช่างว่างกี่คน สำหรับลูกค้า{people > 1 ? ` ${people} คนพร้อมกัน คนละ ` : "ที่ใช้เวลา "}{DUR_LABEL[dur]} · แตะเพื่อจอง</p>
      <table className="w-full table-fixed text-center" style={{ borderSpacing: 3, borderCollapse: "separate" }}>
        <thead><tr><th className="w-10" />{week.map(({ day }) => (
          <th key={day.date} className="text-xs font-medium" style={{ color: MUTED }}>{day.date === today ? "วันนี้" : DOW[dowOf(day.date)]}<b className="block text-sm" style={{ color: TEXT }}>{dayNo(day.date)}</b></th>
        ))}</tr></thead>
        <tbody>{Array.from({ length: hi - lo }, (_, i) => lo + i).map((h) => (
          <tr key={h} id={`plan-h${h}`}>
            <th className="text-xs font-medium" style={{ color: MUTED }}>{h}:00</th>
            {week.map(({ day, starts }) => {
              const here = starts.filter((s) => Math.floor(s.t / 60) === h);
              const n = Math.max(0, ...here.map((s) => s.count));
              const blank = !day.staff.length || (h + 1) * 60 <= day.open || h * 60 >= day.close || day.date < today || (day.date === today && (h + 1) * 60 <= now);
              const cls = "flex w-full h-9 items-center justify-center rounded-md text-sm font-bold";
              return (
                <td key={day.date} className="p-0">
                  {blank ? <span className={cls} style={{ background: "#F1ECE8", color: "#A79488" }}>{!day.staff.length && day.date >= today && h * 60 >= day.open && h * 60 < day.close ? "?" : ""}</span>
                    : n ? <button type="button" className={cls} style={tone(n, people)} onClick={() => onPick(day.date, here[0].t)} aria-label={`วันที่ ${dayNo(day.date)} เวลา ${h} นาฬิกา ว่าง ${n} คน`}>{n}</button>
                    : <span className={cls} style={tone(0, people)} aria-label={people > 1 ? `ว่างไม่ถึง ${people} คน` : "เต็ม"}><X size={13} strokeWidth={3} /></span>}
                </td>
              );
            })}
          </tr>
        ))}</tbody>
      </table>
      {week.some((w) => !w.day.staff.length && w.day.date >= today) && <p className="px-1 pt-2 text-xs" style={{ color: MUTED }}>? = ยังไม่ได้ลงตารางงานช่าง</p>}
    </div>
  );
}

function Sheet({ title, sub, onClose, children }: { title: string; sub?: string; onClose: () => void; children: React.ReactNode }) {
  useEffect(() => {
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    document.addEventListener("keydown", key);
    return () => document.removeEventListener("keydown", key);
  }, [onClose]);
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center" style={{ background: "rgba(0,0,0,.4)" }} onClick={onClose}>
      <div role="dialog" aria-modal="true" aria-label={title} onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md max-h-[88dvh] overflow-y-auto bg-white rounded-t-2xl p-4" style={{ paddingBottom: "calc(1.25rem + env(safe-area-inset-bottom))" }}>
        <div className="flex justify-between gap-3">
          <div><h2 className="text-lg font-bold">{title}</h2>{sub && <p className="text-[13px]" style={{ color: MUTED }}>{sub}</p>}</div>
          <button type="button" onClick={onClose} aria-label="ปิด" className="w-10 h-10 shrink-0 rounded-full flex items-center justify-center" style={{ background: "#F5EEE8" }}><X size={18} /></button>
        </div>
        {children}
      </div>
    </div>
  );
}

function BookSheet({ sheet, day, board, starts, dur, people, setDur, today, now, branchId, onChange, onClose }: {
  sheet: SheetState; day: PlanDay; board: Board; starts: FreeStart[]; dur: number; people: number; setDur: (d: number) => void;
  today: string; now: number; branchId: string; onChange: (s: SheetState) => void; onClose: () => void;
}) {
  // Opened from a green box: offer the times inside that box first.
  const { within } = sheet;
  const inside = within ? starts.filter((s) => s.t >= within.a && s.t + dur <= within.z && s.laneIds.includes(within.laneId)) : [];
  const list = inside.length ? inside : starts;
  const cur = list.find((s) => s.t >= sheet.t) ?? list[list.length - 1];
  const laneIds = sheet.laneIds.filter((id) => cur?.laneIds.includes(id)).slice(-people);
  // One stylist per customer: a further pick replaces the oldest one.
  const toggle = (id: string) => laneIds.includes(id) ? (people > 1 ? laneIds.filter((x) => x !== id) : laneIds) : [...laneIds, id].slice(-people);
  const i = cur ? list.indexOf(cur) : 0, from = Math.max(0, Math.min(i - 3, list.length - 8));
  const label = "text-sm font-semibold mt-3.5 mb-1.5";
  const opt = (on: boolean) => on ? { background: PRIMARY, color: "white", border: `1px solid ${PRIMARY}` } : { background: "white", border: `1px solid ${BORDER}` };
  return (
    <Sheet title={cur ? `${hhmm(cur.t)}–${hhmm(cur.t + dur)}` : "ไม่มีช่วงว่างพอ"} sub={longDay(day.date) + (people > 1 ? ` · มาพร้อมกัน ${people} คน` : "")} onClose={onClose}>
      <p className={label}>ใช้เวลา{people > 1 && "คนละ"}</p>
      <Segmented label="ใช้เวลา" value={dur} onPick={setDur} options={PLAN_DURATIONS.map((d) => [d, DUR_LABEL[d]] as const)} />
      {cur && (
        <>
          <p className={label}>เวลาเริ่ม</p>
          <div className="flex flex-wrap gap-1.5">
            {list.slice(from, from + 8).map((s) => <TimeChip key={s.t} t={s.t} selected={s === cur} online={onlineOpen(day, dur, s.t, today, now, people)} onPick={() => onChange({ ...sheet, t: s.t, laneIds })} />)}
          </div>
          <p className={label}>ช่างที่ว่าง{people > 1 && <span className="font-normal" style={{ color: MUTED }}> · เลือกได้ {people} คน หรือไม่ระบุก็ได้</span>}</p>
          <div className="flex flex-wrap gap-1.5">
            <button type="button" aria-pressed={!laneIds.length} onClick={() => onChange({ t: cur.t, laneIds: [], within: null })} className="rounded-xl px-3 py-2.5 text-sm font-medium" style={opt(!laneIds.length)}>ไม่ระบุ</button>
            {cur.laneIds.map((id) => (
              <button key={id} type="button" aria-pressed={laneIds.includes(id)} onClick={() => onChange({ t: cur.t, laneIds: toggle(id), within: null })} className="rounded-xl px-3 py-2.5 text-sm font-medium" style={opt(laneIds.includes(id))}>{board.lanes.find((l) => l.id === id)?.name}</button>
            ))}
          </div>
          {!onlineOpen(day, dur, cur.t, today, now, people) && <p className="mt-3 rounded-xl px-3 py-2 text-[13px]" style={{ background: AMBER_BG, color: AMBER }}>เวลานี้ลูกค้าจองออนไลน์เอง{people > 1 && `ครบ ${people} คน`}ไม่ได้ แต่ร้านลงคิวให้ได้</p>}
          <Link href={`/admin/m/new?${new URLSearchParams({ branchId, date: day.date, time: hhmm(cur.t), ...(laneIds.length ? { staffId: laneIds.join(",") } : {}), ...(people > 1 ? { people: String(people) } : {}) })}`} prefetch={false}
            className="block text-center mt-4 rounded-xl py-3.5 text-base font-bold text-white" style={{ background: PRIMARY }}>
            ลงคิว {hhmm(cur.t)}{people > 1 && ` · เริ่มจากคนที่ 1`}
          </Link>
        </>
      )}
    </Sheet>
  );
}
