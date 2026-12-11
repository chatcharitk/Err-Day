"use client";

import { useState, useEffect, useRef, useCallback, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import {
  UserPlus, RefreshCw, Settings, Check, Clock, Undo2, X, Loader2, CircleAlert,
  Sparkles, ArrowLeft, Search, PartyPopper, Fingerprint,
} from "lucide-react";
import ClockPanel from "./ClockPanel";
import type { DeskBooking } from "@/lib/desk";
import { customerLabel } from "@/lib/customer-name";
import CouponBadge from "@/components/CouponBadge";

const PRIMARY = "#8B1D24";
const TEXT    = "#3B2A24";
const MUTED   = "#A08070";
const BORDER  = "#E8D8CC";
const BG      = "#FDF8F3";
const GREEN   = "#166534";
const GREENBG = "#F0FDF4";

interface StaffItem { id: string; name: string; shift?: string | null; onDuty?: boolean }
interface CheerService { id: string; name: string; cheerSatang: number }
interface BoardState {
  branchId: string; todayYmd: string; staff: StaffItem[]; bookings: DeskBooking[];
  cheerServices: CheerService[];
}

/**
 * Branches run 08:00–21:00 (10:00 on Sunday). The in-store iPads are left
 * powered on overnight, so without this gate they poll ~230 times between close
 * and open for a board nobody is looking at.
 *
 * One hour of slack on each side covers early setup and late closing. The kiosk
 * device's clock IS Bangkok time (it sits in the shop), so local hours are the
 * right basis here — no UTC+7 shift, unlike the server-side date handling.
 *
 * Polling resuming late is harmless: the visibilitychange handler force-refreshes
 * on wake, and any local action refreshes immediately.
 */
function withinOpeningHours(d: Date = new Date()): boolean {
  const h = d.getHours();
  return h >= 7 && h < 22;
}

export default function DeskBoard({
  branchName, initial,
}: {
  branchName: string;
  initial: BoardState;
}) {
  const router = useRouter();
  const [board, setBoard]   = useState<BoardState>(initial);
  const [now, setNow]       = useState(() => Date.now());
  const [walkinOpen, setWalkinOpen] = useState(false);
  const [memberOpen, setMemberOpen] = useState(false);
  const [clockOpen, setClockOpen]   = useState(false);
  const [cheerForId, setCheerForId] = useState<string | null>(null);
  const [busy, setBusy]     = useState<Set<string>>(new Set());
  const [error, setError]   = useState<string | null>(null);
  const [syncing, setSyncing] = useState(false);

  // While an action is in flight, polling must not overwrite optimistic state.
  const pendingRef = useRef(0);

  // Deployment marker from the first poll. The in-store iPads keep this page
  // open all day, so without this they'd run stale JS forever after a deploy —
  // when the server starts reporting a different rev, reload to pick it up.
  const revRef = useRef<string | null>(null);

  // Server-issued board fingerprint. Sent back on the next poll so the server
  // can answer a tiny {unchanged:true} (one cheap query) instead of rebuilding
  // the whole board — most polls on a quiet board take this path.
  const etagRef = useRef<string | null>(null);

  const refresh = useCallback(async (opts?: { force?: boolean }) => {
    if (pendingRef.current > 0) return;
    try {
      setSyncing(true);
      const etag = !opts?.force ? etagRef.current : null;
      const res = await fetch(`/api/kiosk/bookings${etag ? `?etag=${encodeURIComponent(etag)}` : ""}`, { cache: "no-store" });
      if (res.status === 401) { router.replace("/desk/setup"); return; }
      if (!res.ok) return;
      const data = await res.json();
      if (pendingRef.current > 0) return; // an action started mid-fetch
      if (typeof data.rev === "string" && data.rev !== "dev") {
        if (revRef.current && revRef.current !== data.rev) { window.location.reload(); return; }
        revRef.current = data.rev;
      }
      if (typeof data.etag === "string") etagRef.current = data.etag;
      if (data.unchanged) return; // board fingerprint matched — keep current state
      setBoard({
        branchId: data.branchId, todayYmd: data.todayYmd, staff: data.staff, bookings: data.bookings,
        cheerServices: data.cheerServices ?? [],
      });
    } catch { /* keep last good state */ }
    finally { setSyncing(false); }
  }, [router]);

  // Poll the board so the two devices + admin stay in sync — but only while the
  // screen is awake. A sleeping / backgrounded device stops polling and refreshes
  // immediately when it wakes. Local actions refresh instantly (act() below), so
  // this interval only bounds CROSS-device lag, never the operator's own screen.
  //
  // 150s, not 45s: every poll is a serverless invocation, and on Fluid we pay the
  // function's CPU boot even when the etag probe answers {unchanged:true} — the
  // cheap probe saves DB work, not CPU. Two always-on iPads at 45s was ~1.9k
  // invocations/day, the single largest CPU line in the account.
  useEffect(() => {
    const id = setInterval(() => {
      if (document.visibilityState !== "visible") return;
      if (!withinOpeningHours()) return;
      refresh();
    }, 150_000);
    const onVisible = () => {
      // Waking from sleep: force a full board fetch (skip the etag probe) so a
      // stale staff list also corrects itself on wake.
      if (document.visibilityState === "visible") { setNow(Date.now()); refresh({ force: true }); }
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => { clearInterval(id); document.removeEventListener("visibilitychange", onVisible); };
  }, [refresh]);

  // The clock + "in service for N min" labels are minute-precision, so a 30s
  // tick is plenty — avoids re-rendering the whole board every second (needless
  // work that was noticeable on older in-store hardware).
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(id);
  }, []);

  // Auto-dismiss the error toast.
  useEffect(() => {
    if (!error) return;
    const id = setTimeout(() => setError(null), 4000);
    return () => clearTimeout(id);
  }, [error]);

  function patchBooking(id: string, patch: Partial<DeskBooking>) {
    setBoard(b => ({ ...b, bookings: b.bookings.map(x => x.id === id ? { ...x, ...patch } : x) }));
  }

  // Run a mutation: optimistic patch → POST → reconcile via refresh.
  async function act(id: string, optimistic: Partial<DeskBooking>, url: string, body: object, errMsg: string) {
    pendingRef.current += 1;
    setBusy(s => new Set(s).add(id));
    patchBooking(id, optimistic);
    try {
      const res = await fetch(url, {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
      });
      if (!res.ok) {
        const d = await res.json().catch(() => ({}));
        setError(d.error ?? errMsg);
      }
    } catch {
      setError(errMsg);
    } finally {
      pendingRef.current -= 1;
      setBusy(s => { const n = new Set(s); n.delete(id); return n; });
      refresh();
    }
  }

  function checkin(b: DeskBooking, staff: StaffItem) {
    act(b.id,
      { staffId: staff.id, staffName: staff.name, checkedInAt: new Date().toISOString(),
        deskStatus: "IN_SERVICE", status: b.status === "PENDING" ? "CONFIRMED" : b.status },
      "/api/kiosk/checkin", { bookingId: b.id, staffId: staff.id }, "เช็คอินไม่สำเร็จ");
  }
  function finish(b: DeskBooking) {
    act(b.id, { deskStatus: "DONE", status: "COMPLETED" },
      "/api/kiosk/finish", { bookingId: b.id }, "บันทึกเสร็จสิ้นไม่สำเร็จ");
  }
  function undo(b: DeskBooking) {
    const optimistic: Partial<DeskBooking> = b.deskStatus === "DONE"
      ? { deskStatus: "IN_SERVICE", status: "CONFIRMED" }
      : { deskStatus: "WAITING", checkedInAt: null };
    act(b.id, optimistic, "/api/kiosk/undo", { bookingId: b.id }, "ย้อนกลับไม่สำเร็จ");
  }

  // ค่าเชียร์ — add/replace or remove a cheer pick; refresh reconciles.
  async function cheerAct(bookingId: string, method: "POST" | "DELETE", body: object) {
    pendingRef.current += 1;
    setBusy(s => new Set(s).add(bookingId));
    try {
      const res = await fetch("/api/kiosk/cheer", {
        method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
      });
      if (!res.ok) {
        const d = await res.json().catch(() => ({}));
        setError(d.error ?? "บันทึกค่าเชียร์ไม่สำเร็จ");
      }
    } catch {
      setError("บันทึกค่าเชียร์ไม่สำเร็จ");
    } finally {
      pendingRef.current -= 1;
      // Reload before clearing busy so the modal's highlight never flickers back.
      await refresh({ force: true });
      setBusy(s => { const n = new Set(s); n.delete(bookingId); return n; });
    }
  }

  const canCheer = board.cheerServices.length > 0;
  const cheerFor = cheerForId ? board.bookings.find(b => b.id === cheerForId) ?? null : null;

  const waiting   = board.bookings.filter(b => b.deskStatus === "WAITING");
  const inService = board.bookings.filter(b => b.deskStatus === "IN_SERVICE");
  const done      = board.bookings.filter(b => b.deskStatus === "DONE");

  const clockDate = new Date(now);
  const timeStr = clockDate.toLocaleTimeString("th-TH", { hour: "2-digit", minute: "2-digit" });
  const dateStr = clockDate.toLocaleDateString("th-TH", { weekday: "long", day: "numeric", month: "long" });

  return (
    <main className="min-h-screen pb-32" style={{ background: BG }}>
      {/* Header */}
      <header className="sticky top-0 z-30 px-4 py-3" style={{ background: PRIMARY }}>
        <div className="max-w-7xl mx-auto flex items-center justify-between gap-3">
          <div className="min-w-0">
            <h1 className="text-white text-xl font-bold leading-tight truncate">{branchName}</h1>
            <p className="text-white/70 text-xs mt-0.5">{dateStr}</p>
          </div>
          <div className="flex items-center gap-2 flex-shrink-0">
            <div className="text-right mr-1 hidden sm:block">
              <p className="text-white text-2xl font-bold leading-none tabular-nums">{timeStr}</p>
            </div>
            <button onClick={() => setClockOpen(true)}
              className="flex items-center gap-1.5 px-4 py-3 rounded-2xl text-white font-semibold active:scale-95 transition-transform"
              style={{ background: "rgba(255,255,255,0.16)", border: "1px solid rgba(255,255,255,0.35)" }}>
              <Fingerprint size={18} /> ลงเวลา
            </button>
            <button onClick={() => refresh({ force: true })} title="รีเฟรช"
              className="p-3 rounded-2xl text-white/90 active:scale-95 transition-transform"
              style={{ border: "1px solid rgba(255,255,255,0.3)" }}>
              <RefreshCw size={18} className={syncing ? "animate-spin" : ""} />
            </button>
            <a href="/desk/setup" title="ตั้งค่าอุปกรณ์"
              className="p-3 rounded-2xl text-white/80 active:scale-95 transition-transform"
              style={{ border: "1px solid rgba(255,255,255,0.3)" }}>
              <Settings size={18} />
            </a>
          </div>
        </div>
      </header>

      {/* Two columns: LEFT = today's schedule (waiting to check in),
          RIGHT = in-service (top) + finished (bottom). */}
      <div className="max-w-7xl mx-auto px-4 pt-4 grid grid-cols-1 lg:grid-cols-2 gap-5">
        {/* LEFT — upcoming schedule */}
        <section>
          <SectionHeader title="คิววันนี้ · รอเช็คอิน" count={waiting.length} color="#9A3412" />
          {waiting.length === 0 ? (
            <EmptyHint text="ไม่มีลูกค้าที่รอเช็คอิน" />
          ) : (
            <div className="space-y-3">
              {waiting.map(b => (
                <WaitingCard key={b.id} b={b} staff={board.staff} busy={busy.has(b.id)} onCheckin={checkin} />
              ))}
            </div>
          )}
        </section>

        {/* RIGHT — in service, then finished */}
        <div className="space-y-5">
          <section>
            <SectionHeader title="กำลังบริการ" count={inService.length} color={PRIMARY} />
            {inService.length === 0 ? (
              <EmptyHint text="ยังไม่มีลูกค้าที่กำลังบริการ" />
            ) : (
              <div className="space-y-3">
                {inService.map(b => (
                  <InServiceCard key={b.id} b={b} now={now} busy={busy.has(b.id)} onFinish={finish} onUndo={undo}
                    onCheer={canCheer ? () => setCheerForId(b.id) : undefined} />
                ))}
              </div>
            )}
          </section>

          <section>
            <SectionHeader title="เสร็จสิ้นวันนี้" count={done.length} color={GREEN} />
            {done.length === 0 ? (
              <EmptyHint text="ยังไม่มีรายการที่เสร็จสิ้น" />
            ) : (
              <div className="space-y-2">
                {done.map(b => (
                  <DoneCard key={b.id} b={b} busy={busy.has(b.id)} onUndo={undo}
                    onCheer={canCheer ? () => setCheerForId(b.id) : undefined} />
                ))}
              </div>
            )}
          </section>
        </div>
      </div>

      {/* Fixed bottom action bar — the walk-in buttons live here so they're
          always within reach on the standing iPad, no scrolling back up. */}
      <div className="fixed bottom-0 inset-x-0 z-40 px-4 pt-3"
        style={{
          background: "rgba(253,248,243,0.96)",
          borderTop: `1px solid ${BORDER}`,
          backdropFilter: "blur(8px)",
          paddingBottom: "calc(env(safe-area-inset-bottom, 0px) + 12px)",
        }}>
        <div className="max-w-7xl mx-auto flex gap-3">
          <button onClick={() => setWalkinOpen(true)}
            className="flex-1 flex items-center justify-center gap-2 py-4 rounded-2xl text-lg font-bold active:scale-[0.98] transition-transform"
            style={{ background: PRIMARY, color: "white" }}>
            <UserPlus size={22} /> วอร์คอิน
          </button>
          <button onClick={() => setMemberOpen(true)}
            className="flex-1 flex items-center justify-center gap-2 py-4 rounded-2xl text-lg font-bold active:scale-[0.98] transition-transform"
            style={{ background: GREEN, color: "white" }}>
            <Sparkles size={20} /> วอร์คอิน สมาชิก
          </button>
        </div>
      </div>

      {/* Error toast — sits above the bottom action bar */}
      {error && (
        <div className="fixed bottom-28 left-1/2 -translate-x-1/2 z-50 flex items-center gap-2 px-4 py-3 rounded-xl text-sm font-medium shadow-lg"
          style={{ background: "#FEF2F2", color: "#991B1B", border: "1px solid #FECACA" }}>
          <CircleAlert size={16} /> {error}
        </div>
      )}

      {walkinOpen && (
        <WalkinModal staff={board.staff}
          onClose={() => setWalkinOpen(false)}
          onDone={() => { setWalkinOpen(false); refresh(); }}
          onError={setError} />
      )}

      {cheerFor && (
        <CheerModal key={cheerFor.id} b={cheerFor} staff={board.staff} services={board.cheerServices}
          busy={busy.has(cheerFor.id)}
          onAdd={(serviceId, staffId) => cheerAct(cheerFor.id, "POST", { bookingId: cheerFor.id, serviceId, staffId })}
          onRemove={cheerId => cheerAct(cheerFor.id, "DELETE", { cheerId })}
          onClose={() => setCheerForId(null)} />
      )}

      {clockOpen && <ClockPanel onClose={() => setClockOpen(false)} />}

      {memberOpen && (
        <MemberWalkinModal staff={board.staff}
          onClose={() => setMemberOpen(false)}
          onDone={() => { setMemberOpen(false); refresh(); }}
          onError={setError} />
      )}
    </main>
  );
}

// ── Section helpers ────────────────────────────────────────────────────────────

function SectionHeader({ title, count, color }: { title: string; count: number; color: string }) {
  return (
    <div className="flex items-center gap-2 mb-2 px-1">
      <h2 className="text-base font-bold" style={{ color: TEXT }}>{title}</h2>
      <span className="text-xs font-bold px-2 py-0.5 rounded-full" style={{ background: color, color: "white" }}>
        {count}
      </span>
    </div>
  );
}

function EmptyHint({ text }: { text: string }) {
  return (
    <div className="rounded-2xl bg-white px-4 py-6 text-center text-sm" style={{ color: MUTED, border: `1px solid ${BORDER}` }}>
      {text}
    </div>
  );
}

function CustomerLine({ b }: { b: DeskBooking }) {
  return (
    <div>
      <p className="text-lg font-bold leading-tight" style={{ color: TEXT }}>
        {customerLabel({ name: b.customerName, nickname: b.customerNickname })}
        {b.isWalkin && (
          <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-full ml-2 align-middle"
            style={{ background: "#FEF3C7", color: "#92400E" }}>วอร์คอิน</span>
        )}
      </p>
      {/* Membership status — large + always shown (both states) so staff never have to
          infer "no badge = non-member"; that's what got missed before. */}
      <p className="mt-1">
        {b.memberStatus === "active" && (
          <span className="text-sm font-bold px-2.5 py-1 rounded-full inline-flex items-center gap-1"
            style={{ background: GREEN, color: "white" }}>
            <Sparkles size={14} /> สมาชิก
          </span>
        )}
        {b.memberStatus === "expired" && (
          <span className="text-sm font-bold px-2.5 py-1 rounded-full inline-flex items-center gap-1"
            style={{ background: "#FFFBEB", color: "#B45309", border: "1.5px solid #FDE68A" }}>
            สมาชิกหมดอายุ
          </span>
        )}
        {b.memberStatus === "none" && (
          <span className="text-sm font-bold px-2.5 py-1 rounded-full inline-flex items-center gap-1"
            style={{ background: "#F1F5F9", color: "#475569" }}>
            ไม่ใช่สมาชิก
          </span>
        )}
        {b.coupon && <> <CouponBadge coupon={b.coupon} size="lg" /></>}
      </p>
      {b.heldMembership && (
        <p className="mt-1.5 text-sm font-bold px-2.5 py-1.5 rounded-lg"
          style={{ background: "#FEF3C7", color: "#92400E", border: "1.5px solid #F59E0B" }}>
          🎟 จ่ายล่วงหน้าแล้ว (สมาชิก/บุฟเฟ่ต์) — ต้องเปิดใช้งานก่อนคิดเงิน
        </p>
      )}
      {b.fiveVisitPackageUsesLeft !== null && (
        <p className="mt-2">
          <span className="text-sm font-extrabold px-3 py-1.5 rounded-lg inline-flex items-center gap-1.5"
            style={{ background: "#DBEAFE", color: "#1D4ED8", border: "2px solid #60A5FA" }}>
            แพ็กเกจ 5 ครั้ง · เหลือ {b.fiveVisitPackageUsesLeft} ครั้ง
          </span>
        </p>
      )}
    </div>
  );
}

// ── Cards ───────────────────────────────────────────────────────────────────────

function WaitingCard({ b, staff, busy, onCheckin }: {
  b: DeskBooking; staff: StaffItem[]; busy: boolean; onCheckin: (b: DeskBooking, s: StaffItem) => void;
}) {
  return (
    <div className="rounded-2xl bg-white p-3.5" style={{ border: `1.5px solid ${BORDER}`, opacity: busy ? 0.6 : 1 }}>
      <div className="flex items-start justify-between gap-2 mb-2">
        <div className="min-w-0">
          <CustomerLine b={b} />
          <p className="text-sm mt-0.5" style={{ color: MUTED }}>{b.serviceName}</p>
        </div>
        <span className="text-sm font-bold tabular-nums flex-shrink-0 px-2 py-1 rounded-lg"
          style={{ background: "#FFF8F4", color: PRIMARY }}>{b.startTime}</span>
      </div>
      {b.notes && <p className="text-xs mb-2 px-2 py-1 rounded-lg" style={{ background: "#FFFBEB", color: "#92400E" }}>📝 {b.notes}</p>}
      <p className="text-[11px] font-semibold mb-1.5" style={{ color: MUTED }}>แตะชื่อช่างเมื่อลูกค้ามาถึง</p>
      <div className="flex flex-wrap gap-2">
        {staff.length === 0 && <span className="text-xs" style={{ color: MUTED }}>ยังไม่มีพนักงาน</span>}
        <StaffChoices staff={staff} openIf={s => s.id === b.staffId}
          moreClassName="px-3 py-2.5 rounded-xl text-sm font-semibold"
          render={(s, other) => (
            <button key={s.id} disabled={busy} onClick={() => onCheckin(b, s)}
              className="px-4 py-2.5 rounded-xl text-sm font-bold active:scale-95 transition-transform disabled:opacity-50"
              style={other ? { background: "white", color: PRIMARY, border: `1.5px solid ${PRIMARY}` } : { background: PRIMARY, color: "white" }}>
              {s.name}
            </button>
          )} />
      </div>
    </div>
  );
}

function InServiceCard({ b, now, busy, onFinish, onUndo, onCheer }: {
  b: DeskBooking; now: number; busy: boolean; onFinish: (b: DeskBooking) => void; onUndo: (b: DeskBooking) => void;
  onCheer?: () => void;
}) {
  const mins = b.checkedInAt ? Math.max(0, Math.floor((now - Date.parse(b.checkedInAt)) / 60000)) : 0;
  return (
    <div className="rounded-2xl bg-white p-3.5" style={{ border: `2px solid ${PRIMARY}`, opacity: busy ? 0.6 : 1 }}>
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <CustomerLine b={b} />
          <p className="text-sm mt-0.5" style={{ color: MUTED }}>{b.serviceName} · {b.startTime}</p>
          <div className="flex items-center gap-2 mt-2 flex-wrap">
            <span className="text-sm font-bold px-2.5 py-1 rounded-lg" style={{ background: PRIMARY, color: "white" }}>
              ช่าง {b.staffName ?? "—"}
            </span>
            <span className="flex items-center gap-1 text-xs" style={{ color: MUTED }}>
              <Clock size={12} /> {mins} นาที
            </span>
          </div>
          <CheerChips b={b} />
        </div>
      </div>
      <div className="flex items-center gap-2 mt-3">
        {onCheer && (
          <button disabled={busy} onClick={onCheer}
            className="flex items-center gap-1.5 px-4 py-3 rounded-xl text-base font-bold active:scale-95 transition-transform disabled:opacity-50"
            style={{ background: "#FFF7ED", color: "#C2410C", border: "1.5px solid #FDBA74" }}>
            <PartyPopper size={18} /> เชียร์
          </button>
        )}
        <button disabled={busy} onClick={() => onFinish(b)}
          className="flex-1 flex items-center justify-center gap-2 py-3 rounded-xl text-base font-bold active:scale-[0.98] transition-transform disabled:opacity-50"
          style={{ background: GREEN, color: "white" }}>
          {busy ? <Loader2 size={18} className="animate-spin" /> : <Check size={18} />} เสร็จแล้ว
        </button>
        <button disabled={busy} onClick={() => onUndo(b)} title="ยกเลิกเช็คอิน"
          className="flex items-center gap-1 px-3 py-3 rounded-xl text-xs font-semibold active:scale-95 transition-transform disabled:opacity-50"
          style={{ border: `1px solid ${BORDER}`, color: MUTED }}>
          <Undo2 size={15} />
        </button>
      </div>
    </div>
  );
}

function DoneCard({ b, busy, onUndo, onCheer }: {
  b: DeskBooking; busy: boolean; onUndo: (b: DeskBooking) => void; onCheer?: () => void;
}) {
  return (
    <div className="rounded-xl px-3.5 py-2.5 flex items-center gap-3" style={{ background: GREENBG, border: "1px solid #BBF7D0", opacity: busy ? 0.6 : 1 }}>
      <Check size={18} style={{ color: GREEN }} className="flex-shrink-0" />
      <div className="flex-1 min-w-0">
        <p className="text-sm font-semibold truncate" style={{ color: TEXT }}>
          {b.customerName}
          {b.isWalkin && <span className="text-[10px] ml-1.5" style={{ color: MUTED }}>(วอร์คอิน)</span>}
        </p>
        <p className="text-xs truncate" style={{ color: MUTED }}>{b.serviceName} · ช่าง {b.staffName ?? "—"}</p>
        {b.fiveVisitPackageUsesLeft !== null && (
          <p className="text-xs font-extrabold mt-1" style={{ color: "#1D4ED8" }}>
            แพ็กเกจ 5 ครั้ง · เหลือ {b.fiveVisitPackageUsesLeft} ครั้ง
          </p>
        )}
        <CheerChips b={b} small />
      </div>
      {onCheer && (
        <button disabled={busy} onClick={onCheer} title="เชียร์"
          className="text-xs font-bold flex items-center gap-1 px-2.5 py-1.5 rounded-lg flex-shrink-0 active:scale-95 transition-transform disabled:opacity-50"
          style={{ background: "#FFF7ED", color: "#C2410C", border: "1px solid #FDBA74" }}>
          <PartyPopper size={14} /> เชียร์
        </button>
      )}
      {/* Read-only payment badge — only admin flows can mark a booking paid. */}
      {!b.paidAt && (
        <span className="text-[11px] font-semibold px-2 py-1 rounded-lg flex-shrink-0"
          style={{ background: "#FFFBEB", color: "#B45309", border: "1px solid #FDE68A" }}>
          ยังไม่ชำระ
        </span>
      )}
      <button disabled={busy} onClick={() => onUndo(b)} title="ย้อนกลับ"
        className="text-xs flex items-center gap-1 px-2 py-1.5 rounded-lg active:scale-95 transition-transform disabled:opacity-50"
        style={{ color: MUTED }}>
        <Undo2 size={14} /> ย้อนกลับ
      </button>
    </div>
  );
}

// ── ค่าเชียร์ ─────────────────────────────────────────────────────────────────────

const baht = (satang: number) => `฿${(satang / 100).toLocaleString("th-TH")}`;

function CheerChips({ b, small }: { b: DeskBooking; small?: boolean }) {
  if (b.cheers.length === 0) return null;
  return (
    <div className={`flex flex-wrap gap-1.5 ${small ? "mt-1" : "mt-2"}`}>
      {b.cheers.map(c => (
        <span key={c.id} className={`${small ? "text-[11px]" : "text-xs"} font-bold px-2 py-0.5 rounded-full inline-flex items-center gap-1`}
          style={{ background: "#FFF7ED", color: "#C2410C", border: "1px solid #FDBA74" }}>
          🎉 {c.serviceName} · {c.staffName} · {baht(c.amountSatang)}
        </span>
      ))}
    </div>
  );
}

// Who sold the customer a treatment upgrade? Pick the treatment (defaults to the
// booking's own service when it carries a cheer rate — walk-ins are always
// สระไดร์, so the upsold treatment is usually picked here), then tap the staff.
function CheerModal({ b, staff, services, busy, onAdd, onRemove, onClose }: {
  b: DeskBooking; staff: StaffItem[]; services: CheerService[]; busy: boolean;
  onAdd: (serviceId: string, staffId: string) => void;
  onRemove: (cheerId: string) => void;
  onClose: () => void;
}) {
  const [serviceId, setServiceId] = useState<string>(() =>
    services.find(s => s.id === b.serviceId)?.id ?? services[0]?.id ?? "");
  // Tapped name, shown straight away while the save round-trips; after that the
  // highlight follows whoever is recorded for the selected treatment.
  const [picked, setPicked] = useState<{ serviceId: string; staffId: string } | null>(null);
  const savedStaffId = b.cheers.find(c => c.serviceId === serviceId)?.staffId ?? null;
  const activeStaffId = busy && picked?.serviceId === serviceId ? picked.staffId : savedStaffId;
  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4" style={{ background: "rgba(0,0,0,0.45)" }}
      onClick={onClose}>
      <div className="w-full sm:max-w-lg bg-white rounded-t-3xl sm:rounded-3xl p-5 max-h-[90vh] overflow-y-auto"
        onClick={e => e.stopPropagation()}>
        <div className="flex items-start justify-between gap-3 mb-1">
          <div className="min-w-0">
            <h2 className="text-xl font-bold flex items-center gap-2" style={{ color: TEXT }}>
              <PartyPopper size={20} style={{ color: "#C2410C" }} /> ค่าเชียร์
            </h2>
            <p className="text-sm mt-0.5 truncate" style={{ color: MUTED }}>{b.customerName} · {b.serviceName}</p>
          </div>
          <button onClick={onClose} className="p-2 rounded-xl" style={{ color: MUTED }}><X size={22} /></button>
        </div>

        {b.cheers.length > 0 && (
          <div className="mt-3 space-y-2">
            <p className="text-xs font-semibold" style={{ color: MUTED }}>บันทึกแล้ว</p>
            {b.cheers.map(c => (
              <div key={c.id} className="flex items-center gap-2 px-3 py-2 rounded-xl"
                style={{ background: "#FFF7ED", border: "1px solid #FDBA74" }}>
                <span className="flex-1 text-sm font-semibold" style={{ color: "#9A3412" }}>
                  🎉 {c.serviceName} · {c.staffName} · {baht(c.amountSatang)}
                </span>
                <button disabled={busy} onClick={() => { if (picked?.serviceId === c.serviceId) setPicked(null); onRemove(c.id); }} title="ลบ"
                  className="p-1.5 rounded-lg active:scale-95 disabled:opacity-50" style={{ color: "#9A3412" }}>
                  <X size={16} />
                </button>
              </div>
            ))}
          </div>
        )}

        <p className="text-xs font-semibold mt-4 mb-1.5" style={{ color: MUTED }}>1. ทรีตเมนต์ที่เชียร์</p>
        <div className="flex flex-wrap gap-2">
          {services.map(s => {
            const on = s.id === serviceId;
            return (
              <button key={s.id} onClick={() => setServiceId(s.id)}
                className="px-3.5 py-2.5 rounded-xl text-sm font-bold active:scale-95 transition-transform"
                style={on
                  ? { background: "#C2410C", color: "white", border: "1.5px solid #C2410C" }
                  : { background: "white", color: TEXT, border: `1.5px solid ${BORDER}` }}>
                {s.name} <span className={on ? "text-white/80" : ""} style={on ? undefined : { color: MUTED }}>+{baht(s.cheerSatang)}</span>
              </button>
            );
          })}
        </div>

        <p className="text-xs font-semibold mt-4 mb-1.5" style={{ color: MUTED }}>2. แตะชื่อพนักงานที่เชียร์</p>
        <div className="flex flex-wrap gap-2">
          {staff.length === 0 && <span className="text-xs" style={{ color: MUTED }}>ยังไม่มีพนักงาน</span>}
          <StaffChoices staff={staff} openIf={s => s.id === activeStaffId}
            moreClassName="px-3 py-3 rounded-xl text-sm font-semibold"
            render={s => (
              <button key={s.id} disabled={busy || !serviceId}
                onClick={() => { setPicked({ serviceId, staffId: s.id }); onAdd(serviceId, s.id); }}
                className="px-4 py-3 rounded-xl text-base font-bold active:scale-95 transition-transform disabled:opacity-50"
                style={s.id === activeStaffId
                  ? { background: PRIMARY, color: "white", border: `2px solid ${PRIMARY}` }
                  : { background: "white", color: PRIMARY, border: `2px solid ${PRIMARY}` }}>
                {s.name}
              </button>
            )} />
        </div>
        <p className="text-[11px] mt-3" style={{ color: MUTED }}>
          เลือกทรีตเมนต์เดิมซ้ำ = เปลี่ยนคนเชียร์ · ค่าเชียร์จะเข้าค่าตอบแทนรายวันของพนักงาน
        </p>
        <button onClick={onClose}
          className="w-full mt-4 py-3.5 rounded-2xl text-base font-bold active:scale-[0.98] transition-transform"
          style={{ background: GREEN, color: "white" }}>
          {busy ? <Loader2 size={18} className="animate-spin inline" /> : "เสร็จ"}
        </button>
      </div>
    </div>
  );
}

// ── Walk-in modal ────────────────────────────────────────────────────────────────

// Walk-in is always wash & blow (สระไดร์) — no service picker. Tap the serving
// staff to start immediately, or "ยังไม่ระบุช่าง" to drop it into the waiting
// list for someone to pick up.
function WalkinModal({ staff, onClose, onDone, onError }: {
  staff: StaffItem[];
  onClose: () => void; onDone: () => void; onError: (msg: string) => void;
}) {
  const [saving, setSaving] = useState(false);

  async function create(staffId: string) {
    if (saving) return;
    setSaving(true);
    try {
      const res = await fetch("/api/kiosk/walkin", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify(staffId ? { staffId } : {}),
      });
      if (!res.ok) {
        const d = await res.json().catch(() => ({}));
        onError(d.error ?? "บันทึกไม่สำเร็จ");
        setSaving(false);
        return;
      }
      onDone();
    } catch {
      onError("เกิดข้อผิดพลาด");
      setSaving(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-black/40 backdrop-blur-sm"
      onClick={e => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="bg-white w-full sm:max-w-lg rounded-t-3xl sm:rounded-3xl overflow-hidden max-h-[92vh] flex flex-col">
        <div className="px-5 py-4 flex items-center justify-between flex-shrink-0" style={{ background: PRIMARY }}>
          <h2 className="text-white font-bold text-lg flex items-center gap-2"><UserPlus size={20} /> ลูกค้าวอร์คอิน · สระไดร์</h2>
          <button onClick={onClose} className="text-white/80 p-1"><X size={24} /></button>
        </div>

        <div className="flex-1 overflow-y-auto p-5">
          <p className="text-base font-bold mb-1" style={{ color: TEXT }}>ใครเป็นช่าง?</p>
          <p className="text-xs mb-4" style={{ color: MUTED }}>แตะชื่อช่างเพื่อเริ่มบริการ หรือเลือก “ยังไม่ระบุช่าง”</p>
          {saving ? (
            <div className="flex items-center justify-center py-12" style={{ color: MUTED }}>
              <Loader2 size={24} className="animate-spin" />
            </div>
          ) : (
            <StaffPickGrid staff={staff} onPick={create} />
          )}
        </div>
      </div>
    </div>
  );
}

/**
 * Staff buttons with today's team first: people on today's shift (or already
 * serving a customer) show straight away; everyone else at the branch folds
 * under one "คนอื่น" button so the desk isn't cluttered with people who aren't
 * in today. When nobody is scheduled today, everyone shows.
 */
function StaffChoices({ staff, render, moreClassName, openIf }: {
  staff: StaffItem[];
  render: (s: StaffItem, other: boolean) => ReactNode;
  moreClassName: string;
  /** Unfold automatically when one of the folded people matches (e.g. already picked). */
  openIf?: (s: StaffItem) => boolean;
}) {
  const [open, setOpen] = useState(false);
  const scheduled = staff.some(s => s.onDuty);
  const main = scheduled ? staff.filter(s => s.onDuty) : staff;
  const rest = scheduled ? staff.filter(s => !s.onDuty) : [];
  const unfolded = open || (!!openIf && rest.some(openIf));
  return (
    <>
      {main.map(s => render(s, false))}
      {rest.length > 0 && (unfolded
        ? rest.map(s => render(s, true))
        : <button onClick={() => setOpen(true)} className={`${moreClassName} active:scale-95 transition-transform`}
            style={{ background: "white", color: MUTED, border: `1.5px dashed ${BORDER}` }}>
            + คนอื่น ({rest.length})
          </button>)}
    </>
  );
}

/** Shared "who's serving?" grid — staff buttons + ยังไม่ระบุช่าง. */
function StaffPickGrid({ staff, onPick }: { staff: StaffItem[]; onPick: (staffId: string) => void }) {
  return (
    <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
      <StaffChoices staff={staff}
        moreClassName="py-5 rounded-2xl text-base font-semibold"
        render={(s, other) => (
          <button key={s.id} onClick={() => onPick(s.id)}
            className="py-4 rounded-2xl text-lg font-bold active:scale-95 transition-transform leading-tight"
            style={other ? { background: "white", color: PRIMARY, border: `1.5px solid ${PRIMARY}` } : { background: PRIMARY, color: "white" }}>
            {s.name}
            {s.shift && <span className="block text-xs font-medium mt-0.5 opacity-80 tabular-nums">{s.shift}</span>}
          </button>
        )} />
      <button onClick={() => onPick("")}
        className="py-5 rounded-2xl text-base font-semibold active:scale-95 transition-transform"
        style={{ background: "white", color: TEXT, border: `1.5px solid ${BORDER}` }}>
        ยังไม่ระบุช่าง
      </button>
    </div>
  );
}

// ── Member walk-in modal ─────────────────────────────────────────────────────────

interface MemberLookup {
  customer:     { id: string; name: string; nickname: string | null; phone: string };
  /** active = สมาชิก · expired = เคยเป็นสมาชิก (หมดอายุ/ใช้ครบ) · none = ทั่วไป */
  memberStatus: "active" | "expired" | "none";
  memberUntil:  string | null;
  packages:     { sku: string; expiresAt: string; usagesLeft: number | null }[];
  price:        number; // satang — member price when the membership is valid
}

const PKG_LABEL: Record<string, string> = { "svc-buffet": "บุฟเฟ่ต์", "svc-pkg5": "แพ็กเกจ 5 ครั้ง", "svc-voucher-pjoli-1111": "บัตร PJOLI 11.11" };

function thShortDate(iso: string): string {
  return new Date(iso).toLocaleDateString("th-TH", { timeZone: "Asia/Bangkok", day: "numeric", month: "short" });
}

/** Member walk-in: search the customer by name / nickname / phone, pick the
 *  right person if several match, then pick the serving staff. The booking
 *  lands on the real customer record (member price applied server-side; the
 *  visit counts toward the membership). */
function MemberWalkinModal({ staff, onClose, onDone, onError }: {
  staff: StaffItem[];
  onClose: () => void; onDone: () => void; onError: (msg: string) => void;
}) {
  const [loading, setLoading]   = useState(true);
  const [options, setOptions]   = useState<MemberLookup[]>([]);
  const [result, setResult]     = useState<MemberLookup | null>(null);
  const [saving, setSaving]     = useState(false);
  const [query, setQuery]       = useState("");

  // Load every currently eligible customer when the modal opens; the search
  // field below filters this list immediately as the employee types.
  useEffect(() => {
    let alive = true;
    fetch("/api/kiosk/member")
      .then(res => res.json().then(d => ({ ok: res.ok, d })))
      .then(({ ok, d }) => { if (alive) setOptions(ok ? (d.results ?? []) : []); })
      .catch(() => { if (alive) setOptions([]); })
      .finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, []);

  const normalizedQuery = query.trim().toLocaleLowerCase();
  const visibleOptions = normalizedQuery.length === 0
    ? options
    : options.filter(c =>
        c.customer.name.toLocaleLowerCase().includes(normalizedQuery)
        || c.customer.nickname?.toLocaleLowerCase().includes(normalizedQuery)
        || c.customer.phone.replace(/[\s-]/g, "").includes(normalizedQuery.replace(/[\s-]/g, ""))
      );

  async function create(staffId: string) {
    if (saving || !result) return;
    setSaving(true);
    try {
      const res = await fetch("/api/kiosk/walkin", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ customerId: result.customer.id, ...(staffId ? { staffId } : {}) }),
      });
      if (!res.ok) {
        const d = await res.json().catch(() => ({}));
        onError(d.error ?? "บันทึกไม่สำเร็จ");
        setSaving(false);
        return;
      }
      onDone();
    } catch {
      onError("เกิดข้อผิดพลาด");
      setSaving(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-black/40 backdrop-blur-sm"
      onClick={e => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="bg-white w-full sm:max-w-lg rounded-t-3xl sm:rounded-3xl overflow-hidden max-h-[92vh] flex flex-col">
        <div className="px-5 py-4 flex items-center justify-between flex-shrink-0" style={{ background: GREEN }}>
          <h2 className="text-white font-bold text-lg flex items-center gap-2"><Sparkles size={20} /> วอร์คอิน สมาชิก · สระไดร์</h2>
          <button onClick={onClose} className="text-white/80 p-1"><X size={24} /></button>
        </div>

        <div className="flex-1 overflow-y-auto p-5">
          {!result ? (
            <div>
              <p className="text-base font-bold mb-1" style={{ color: TEXT }}>เลือกสมาชิก{options.length > 0 ? ` (${options.length})` : ""}</p>
              <p className="text-xs mb-3" style={{ color: MUTED }}>พิมพ์ชื่อ ชื่อเล่น หรือเบอร์โทรเพื่อค้นหา</p>

              <label className="flex items-center gap-2 rounded-xl px-3 py-2.5 mb-3" style={{ border: `1.5px solid ${BORDER}`, background: "white" }}>
                <Search size={18} style={{ color: MUTED }} />
                <input
                  value={query}
                  onChange={e => setQuery(e.target.value)}
                  placeholder="ค้นหาสมาชิก"
                  className="min-w-0 flex-1 bg-transparent text-base outline-none"
                  style={{ color: TEXT }}
                  autoFocus
                />
              </label>

              {loading ? (
                <div className="flex items-center justify-center py-12" style={{ color: MUTED }}>
                  <Loader2 size={24} className="animate-spin" />
                </div>
              ) : (
                <div className="rounded-2xl overflow-hidden" style={{ border: `1.5px solid ${BORDER}`, background: "white" }}>
                  {visibleOptions.length === 0 ? (
                    <p className="flex items-center gap-1.5 text-sm px-4 py-4" style={{ color: MUTED }}>
                      <CircleAlert size={15} /> {options.length === 0 ? "ยังไม่มีสมาชิกหรือผู้ถือแพ็กเกจในระบบ" : "ไม่พบสมาชิกที่ค้นหา"}
                    </p>
                  ) : (
                    visibleOptions.map((c, i) => (
                      <button key={c.customer.id} onClick={() => setResult(c)}
                        className="w-full text-left px-4 py-3 flex items-center gap-3 active:bg-black/5 transition-colors"
                        style={{ borderTop: i > 0 ? `1px solid ${BORDER}` : "none" }}>
                        <div className="flex-1 min-w-0">
                          <p className="text-base font-bold truncate" style={{ color: TEXT }}>
                            {customerLabel(c.customer)}
                          </p>
                          <p className="text-xs" style={{ color: MUTED }}>{c.customer.phone}</p>
                        </div>
                        {c.packages.some(p => p.sku === "svc-pkg5") ? (
                          <span className="text-xs font-bold px-2 py-1 rounded-full flex-shrink-0"
                            style={{ background: "#EFF6FF", color: "#1D4ED8", border: "1px solid #BFDBFE" }}>
                            แพ็กเกจ 5 ครั้ง
                          </span>
                        ) : c.memberStatus === "active" ? (
                          <span className="flex items-center gap-1 text-xs font-bold px-2 py-1 rounded-full flex-shrink-0"
                            style={{ background: GREENBG, color: GREEN }}>
                            <Sparkles size={11} /> สมาชิก
                          </span>
                        ) : c.memberStatus === "expired" ? (
                          <span className="text-xs font-bold px-2 py-1 rounded-full flex-shrink-0"
                            style={{ background: "#FFFBEB", color: "#B45309", border: "1px solid #FDE68A" }}>
                            หมดอายุ
                          </span>
                        ) : (
                          <span className="text-xs px-2 py-1 rounded-full flex-shrink-0"
                            style={{ background: "#F3F4F6", color: MUTED }}>
                            ทั่วไป
                          </span>
                        )}
                      </button>
                    ))
                  )}
                </div>
              )}
            </div>
          ) : (
            <div>
              {/* Found customer + membership state */}
              <div className="rounded-2xl p-4 mb-4"
                style={{ background: result.memberStatus === "active" ? GREENBG : "#FFFBEB", border: `1.5px solid ${result.memberStatus === "active" ? "#BBF7D0" : "#FDE68A"}` }}>
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-lg font-bold leading-tight" style={{ color: TEXT }}>
                      {customerLabel(result.customer)}
                    </p>
                    {result.memberStatus === "active" ? (
                      <p className="flex items-center gap-1 text-sm font-semibold mt-1" style={{ color: GREEN }}>
                        <Sparkles size={14} /> สมาชิก{result.memberUntil ? ` · ถึง ${thShortDate(result.memberUntil)}` : ""}
                      </p>
                    ) : result.memberStatus === "expired" ? (
                      <p className="text-sm font-semibold mt-1" style={{ color: "#B45309" }}>
                        สมาชิกหมดอายุ{result.memberUntil ? ` ${thShortDate(result.memberUntil)}` : ""} — คิดราคาปกติ
                      </p>
                    ) : (
                      <p className="text-sm font-semibold mt-1" style={{ color: "#B45309" }}>
                        ไม่ใช่สมาชิก — คิดราคาปกติ
                      </p>
                    )}
                    {result.packages.map(p => (
                      <p key={p.sku} className="text-xs mt-1" style={{ color: MUTED }}>
                        🎟️ {PKG_LABEL[p.sku] ?? p.sku} · ถึง {thShortDate(p.expiresAt)}
                        {p.usagesLeft != null ? ` · เหลือ ${p.usagesLeft} ครั้ง` : ""}
                      </p>
                    ))}
                  </div>
                  <span className="text-lg font-bold flex-shrink-0" style={{ color: result.memberStatus === "active" ? GREEN : TEXT }}>
                    ฿{(result.price / 100).toLocaleString()}
                  </span>
                </div>
                <button onClick={() => setResult(null)}
                  className="flex items-center gap-1 text-xs font-semibold mt-2 px-2 py-1 rounded-lg active:scale-95 transition-transform"
                  style={{ color: MUTED, border: `1px solid ${BORDER}`, background: "white" }}>
                  <ArrowLeft size={12} /> เลือกคนอื่น
                </button>
              </div>

              <p className="text-base font-bold mb-1" style={{ color: TEXT }}>ใครเป็นช่าง?</p>
              <p className="text-xs mb-4" style={{ color: MUTED }}>แตะชื่อช่างเพื่อเริ่มบริการ หรือเลือก “ยังไม่ระบุช่าง”</p>
              {saving ? (
                <div className="flex items-center justify-center py-12" style={{ color: MUTED }}>
                  <Loader2 size={24} className="animate-spin" />
                </div>
              ) : (
                <StaffPickGrid staff={staff} onPick={create} />
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
