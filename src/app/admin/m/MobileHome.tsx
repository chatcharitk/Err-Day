"use client";

import { useEffect, useLayoutEffect, useRef, useState, useMemo, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Plus, Search, MoreVertical, LogOut, RefreshCw,
  Clock, User, Check, X, Sparkles, ShoppingBag, Users, CreditCard, UserCog, BarChart2, Receipt, Gauge, CalendarDays, Wallet, Banknote, Activity, Trash2, Send, Loader2, MessageCircle, Ticket, Truck, ShoppingBasket,
  type LucideIcon, Package } from "lucide-react";
import BrandLogo from "@/components/BrandLogo";
import NotificationBell from "@/components/NotificationBell";
import ScheduleTabs from "./ScheduleTabs";
import StaffRoster, { type RosterStaff } from "./StaffRoster";
import { branchShortName } from "@/lib/branch-display";
import CouponBadge, { type BookingCoupon } from "@/components/CouponBadge";

const PRIMARY = "#8B1D24";
const TEXT    = "#3B2A24";
const MUTED   = "#A08070";
const BORDER  = "#E8D8CC";

type Status = "PENDING" | "CONFIRMED" | "CANCELLED" | "COMPLETED" | "NO_SHOW";

interface Branch { id: string; name: string; }

interface PackageBadge {
  id:         string;
  sku:        string;
  expiresAt:  string;
  usagesLeft: number | null;
  isPending:  boolean;
}

interface BookingRow {
  id:                string;
  startTime:         string;
  endTime:           string;
  status:            Status;
  totalPrice:        number;
  /** Payment received (paidAt set). COMPLETED without this = ยังไม่ชำระ. */
  isPaid:            boolean;
  /** ISO — customer arrived / in the chair (set by the desk board check-in). */
  checkedInAt:       string | null;
  /** Member-adjusted price for display in the overview list. Equals totalPrice for non-members. */
  displayPrice:      number;
  /** True when displayPrice < totalPrice (member rate is cheaper than saved). */
  hasMemberDiscount: boolean;
  serviceName:       string;
  customerName:      string;
  customerPhone:     string;
  staffName:         string | null;
  /** Staff credited with ค่าเชียร์ on this booking (desk เชียร์ button). */
  cheeredBy:         string[];
  /** Paid a membership in advance that still has to be switched on. */
  heldMembership:    boolean;
  /** Special code this booking uses (FREEFLOW, JINNIE100 …). */
  coupon:            BookingCoupon | null;
  addonCount:        number;
  memberStatus:      "active" | "pending" | "expired" | null;
  memberExpiresAt:   string | null;
  packages:          PackageBadge[];
}

interface Props {
  branches:       Branch[];
  activeBranchId: string;
  selectedDate:   string;  // "YYYY-MM-DD"
  bookings:       BookingRow[];
  /** Admin-created ปิดรับจอง windows for the day (staffName null = whole branch). */
  blockedSlots:   BlockedSlotRow[];
  todayDate:      string;
  /** Active staff with their shifts across the date strip's 7 days. */
  roster:         RosterStaff[];
}

interface BlockedSlotRow {
  id:        string;
  startTime: string;
  endTime:   string;
  reason:    string | null;
  staffName: string | null;
}

const STATUS_META: Record<Status, { label: string; bg: string; fg: string }> = {
  PENDING:   { label: "รอยืนยัน",  bg: "#FFF7ED", fg: "#9A3412" },
  CONFIRMED: { label: "ยืนยันแล้ว", bg: "#EFF6FF", fg: "#1D4ED8" },
  COMPLETED: { label: "เสร็จสิ้น",  bg: "#F0FDF4", fg: "#166534" },
  CANCELLED: { label: "ยกเลิก",     bg: "#F3F4F6", fg: "#6B7280" },
  NO_SHOW:   { label: "ไม่มา",       bg: "#FEF2F2", fg: "#991B1B" },
};

const LS_KEY = "admin_m_branch";
/** Where the queue was scrolled to: {view, top} — see the scroll box in MobileHome. */
const SCROLL_KEY = "admin_m_scroll";

/** Generate a 7-day window centered around today, with prev/next arrows for navigation. */
function dateStripDays(selected: string, today: string): { date: string; isToday: boolean; isSelected: boolean }[] {
  const [y, m, d] = selected.split("-").map(Number);
  const sel = new Date(y, m - 1, d);
  const out: { date: string; isToday: boolean; isSelected: boolean }[] = [];
  for (let offset = -2; offset <= 4; offset++) {
    const dd = new Date(sel);
    dd.setDate(sel.getDate() + offset);
    const dateStr = `${dd.getFullYear()}-${String(dd.getMonth() + 1).padStart(2, "0")}-${String(dd.getDate()).padStart(2, "0")}`;
    out.push({
      date:       dateStr,
      isToday:    dateStr === today,
      isSelected: dateStr === selected,
    });
  }
  return out;
}

const DOW_TH = ["อา", "จ", "อ", "พ", "พฤ", "ศ", "ส"];

/** Mobile menu, grouped by what the owner is doing. */
type MenuItem = { label: string; icon: LucideIcon; href?: string; action?: "push"; color?: string; bg?: string };
// Top group = what the owner asked to have on top (19 Dec 2026), in that order.
const MENU_GROUPS: { title: string; main?: boolean; items: MenuItem[] }[] = [
  { title: "ใช้บ่อย", main: true, items: [
    { label: "ลูกค้า", icon: Users, href: "/admin/m/customers" },
    { label: "ตารางงาน", icon: CalendarDays, href: "/admin/m/shifts" },
    { label: "สต็อก", icon: Package, href: "/admin/m/stock" },
    { label: "รายจ่าย", icon: Wallet, href: "/admin/m/expenses" },
    { label: "ค่าตอบแทน", icon: Banknote, href: "/admin/m/payroll" },
    { label: "ย้ายสินค้า", icon: Truck, href: "/admin/m/stock/send" },
    { label: "ภาพรวม", icon: BarChart2, href: "/admin/m/dashboard" },
  ] },
  { title: "หน้าร้าน", items: [
    { label: "แชทลูกค้า", icon: MessageCircle, href: "/admin/m/inbox", color: "#06C755", bg: "#E9F9EF" },
    { label: "ขายหน้าร้าน", icon: ShoppingBag, href: "/admin/m/pos" },
    { label: "ประวัติการขาย", icon: Receipt, href: "/admin/m/history" },
    { label: "หน้าร้านตอนนี้", icon: Activity, href: "/admin/m/live" },
  ] },
  { title: "อื่นๆ", items: [
    { label: "ของที่ต้องเติม", icon: ShoppingBasket, href: "/admin/m/restock" },
    { label: "พนักงาน", icon: UserCog, href: "/admin/m/staff" },
    { label: "สมาชิก", icon: CreditCard, href: "/admin/m/membership" },
    { label: "คูปอง", icon: Ticket, href: "/admin/m/coupons" },
    { label: "ส่งคิวเข้ากลุ่ม", icon: Send, action: "push", color: "#166534", bg: "#F0FDF4" },
    { label: "จำนวนคิวออนไลน์", icon: Gauge, href: "/admin/m/capacity" },
    { label: "สั่งงานผ่าน AI", icon: Sparkles, href: "/admin/ai?from=m" },
  ] },
];

export default function MobileHome({ branches, activeBranchId, selectedDate, bookings, blockedSlots, todayDate, roster }: Props) {
  const router = useRouter();
  const [showMenu, setShowMenu] = useState(false);
  const [isRefreshing, startRefresh] = useTransition();
  const [isNavigating, startNavigate] = useTransition();
  const [confirmingAll, setConfirmingAll] = useState(false);
  const [deletingBlock, setDeletingBlock] = useState<string | null>(null);
  const [showPushSheet, setShowPushSheet] = useState(false);
  const [pushingDay,    setPushingDay]    = useState<"today" | "tomorrow" | null>(null);
  const [pushToast,     setPushToast]     = useState("");

  // Manually push this branch's booking schedule to its LINE group chat.
  const pushBookings = async (day: "today" | "tomorrow") => {
    if (pushingDay) return;
    setPushingDay(day);
    try {
      const res  = await fetch("/api/admin/notify/bookings", {
        method:  "POST",
        headers: { "Content-Type": "application/json" },
        body:    JSON.stringify({ branchId: activeBranchId, day }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) { setPushToast(`ส่งไม่สำเร็จ: ${data.error ?? res.status}`); return; }
      setShowPushSheet(false);
      setPushToast(data.count > 0 ? `ส่งตารางจองเข้ากลุ่มแล้ว (${data.count} คิว)` : "ส่งแล้ว — วันนั้นยังไม่มีการจอง");
    } catch {
      setPushToast("เกิดข้อผิดพลาด — ลองอีกครั้ง");
    } finally {
      setPushingDay(null);
    }
  };

  /** Remove a ปิดรับจอง window — reopens those slots for online booking. */
  const deleteBlock = async (bl: BlockedSlotRow) => {
    if (deletingBlock) return;
    const who = bl.staffName ? `ช่าง${bl.staffName}` : "ทั้งร้าน";
    if (!window.confirm(`ลบการปิดรับจอง ${bl.startTime}–${bl.endTime} (${who})?\nลูกค้าจะจองออนไลน์ช่วงนี้ได้อีกครั้ง`)) return;
    setDeletingBlock(bl.id);
    try {
      const res = await fetch(`/api/admin/blocked-slots/${bl.id}`, { method: "DELETE" });
      if (res.ok) router.refresh();
    } finally { setDeletingBlock(null); }
  };

  const handleRefresh = () => {
    // Server component re-fetches; useTransition gives us a pending flag
    startRefresh(() => router.refresh());
  };

  const confirmAllPending = async () => {
    if (confirmingAll) return;
    setConfirmingAll(true);
    try {
      const res = await fetch("/api/admin/bookings/confirm-day", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ branchId: activeBranchId, date: selectedDate }),
      });
      if (res.ok) router.refresh();
    } finally { setConfirmingAll(false); }
  };

  const buildDateUrl = (dateStr: string) => `?branchId=${activeBranchId}&date=${dateStr}`;

  const activeBranch = branches.find((b) => b.id === activeBranchId);

  // First-load: redirect to last-used branch from localStorage if URL has none
  useEffect(() => {
    try {
      const saved = localStorage.getItem(LS_KEY);
      if (saved && saved !== activeBranchId && branches.some((b) => b.id === saved)) {
        const url = new URL(window.location.href);
        if (!url.searchParams.get("branchId")) {
          url.searchParams.set("branchId", saved);
          window.location.replace(url.toString());
        }
      }
    } catch { /* ignore */ }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // The queue scrolls in its own box (not the page), so the browser no longer
  // brings the admin back to the same row after opening a booking. Do it here;
  // another day or branch starts at the top.
  const scrollRef = useRef<HTMLDivElement>(null);
  const viewKey = `${activeBranchId}|${selectedDate}`;
  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    let top = 0;
    try {
      const saved = JSON.parse(sessionStorage.getItem(SCROLL_KEY) ?? "null");
      if (saved?.view === viewKey) top = Number(saved.top) || 0;
    } catch { /* start at the top */ }
    el.scrollTop = top;
  }, [viewKey]);
  const rememberScroll = (e: React.UIEvent<HTMLDivElement>) => {
    try { sessionStorage.setItem(SCROLL_KEY, JSON.stringify({ view: viewKey, top: e.currentTarget.scrollTop })); } catch { /* ignore */ }
  };

  // Auto-hide the push-result toast.
  useEffect(() => {
    if (!pushToast) return;
    const t = setTimeout(() => setPushToast(""), 2600);
    return () => clearTimeout(t);
  }, [pushToast]);

  const switchBranch = (id: string) => {
    try { localStorage.setItem(LS_KEY, id); } catch {}
    const url = new URL(window.location.href);
    url.searchParams.set("branchId", id);
    router.replace(url.pathname + url.search);
  };

  const switchDate = (dateStr: string) => {
    startNavigate(() => {
      const url = new URL(window.location.href);
      url.searchParams.set("date", dateStr);
      router.replace(url.pathname + url.search);
    });
  };

  const handleLogout = async () => {
    await fetch("/api/admin/auth/logout", { method: "POST" });
    router.replace("/admin/login");
  };

  const days = useMemo(() => dateStripDays(selectedDate, todayDate), [selectedDate, todayDate]);

  const visibleBookings = bookings.filter((b) => b.status !== "CANCELLED");
  const cancelledCount  = bookings.length - visibleBookings.length;
  // "จ่ายแล้ว" = money actually received: COMPLETED alone no longer implies
  // paid (desk เสร็จแล้ว ≠ ชำระ) — finished-but-unpaid gets its own line.
  const paidRevenue     = visibleBookings
    .filter((b) => b.status === "COMPLETED" && b.isPaid)
    .reduce((sum, b) => sum + b.displayPrice, 0);
  const unpaidRevenue   = visibleBookings
    .filter((b) => b.status === "COMPLETED" && !b.isPaid)
    .reduce((sum, b) => sum + b.displayPrice, 0);
  const pendingRevenue  = visibleBookings
    .filter((b) => b.status === "CONFIRMED" || b.status === "PENDING")
    .reduce((sum, b) => sum + b.displayPrice, 0);
  // Count of customers who actually paid — same COMPLETED-and-isPaid rule as
  // paidRevenue above, just a headcount instead of a total.
  const paidCount = visibleBookings.filter((b) => b.status === "COMPLETED" && b.isPaid).length;
  const queueByName: Record<string, number> = {};
  for (const b of visibleBookings) if (b.staffName) queueByName[b.staffName] = (queueByName[b.staffName] ?? 0) + 1;


  // Format date headline
  const [yr, mo, dy] = selectedDate.split("-").map(Number);
  const selDate = new Date(yr, mo - 1, dy);
  const headline = selDate.toLocaleDateString("th-TH", {
    weekday: "long", day: "numeric", month: "long",
  });

  return (
    // Only the inner box scrolls; the round buttons sit outside it. iOS sometimes
    // leaves position:fixed buttons stranded mid-screen after a scroll or keyboard.
    <main className="relative h-dvh overflow-hidden">
      <div ref={scrollRef} onScroll={rememberScroll} className="h-full overflow-y-auto overscroll-contain pb-32">
      {/* ── Top bar ── */}
      <header
        className="sticky top-0 z-20 bg-white"
        style={{ borderBottom: `1px solid ${BORDER}` }}
      >
        <div className="px-4 py-3 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <BrandLogo size="sm" />
            <span className="text-[10px] uppercase tracking-widest" style={{ color: MUTED }}>Admin</span>
          </div>
          <div className="flex items-center gap-1">
            <NotificationBell variant="light" />
            <button
              onClick={handleRefresh}
              disabled={isRefreshing}
              aria-label="รีเฟรช"
              className="w-9 h-9 rounded-full flex items-center justify-center disabled:opacity-60"
              style={{ color: TEXT }}
            >
              <RefreshCw size={17} className={isRefreshing ? "animate-spin" : ""} />
            </button>
            <Link
              href="/admin/m/search"
              aria-label="ค้นหา"
              className="w-9 h-9 rounded-full flex items-center justify-center"
              style={{ color: TEXT }}
            >
              <Search size={18} />
            </Link>
            <button
              onClick={() => setShowMenu(true)}
              aria-label="เมนู"
              className="w-9 h-9 rounded-full flex items-center justify-center"
              style={{ color: TEXT }}
            >
              <MoreVertical size={18} />
            </button>
          </div>
        </div>

        {/* Branch buttons — one tap to switch. Up to 3 branches share one row
            (equal widths, short names) so none hides off-screen. */}
        {branches.length > 1 && (
          <div className={`px-4 pb-3 gap-2 ${branches.length <= 3 ? "grid" : "flex overflow-x-auto"}`}
            style={{ scrollbarWidth: "none", ...(branches.length <= 3 ? { gridTemplateColumns: `repeat(${branches.length}, minmax(0, 1fr))` } : {}) }}>
            {branches.map((b) => (
              <button
                key={b.id}
                onClick={() => switchBranch(b.id)}
                title={b.name}
                className={`${branches.length <= 3 ? "min-w-0 px-1.5" : "flex-shrink-0 px-4"} py-2 rounded-xl text-sm font-medium transition-all truncate`}
                style={{
                  background:  b.id === activeBranchId ? PRIMARY : "#FFF8F4",
                  color:       b.id === activeBranchId ? "white"  : TEXT,
                  border:      `1px solid ${b.id === activeBranchId ? PRIMARY : BORDER}`,
                }}
              >
                {branchShortName(b.name)}
              </button>
            ))}
          </div>
        )}
        {branches.length === 1 && (
          <div className="px-4 pb-3">
            <div className="rounded-xl px-4 py-2.5 text-sm font-medium" style={{ background: "#FFF8F4", border: `1px solid ${BORDER}`, color: TEXT }}>
              {activeBranch?.name}
            </div>
          </div>
        )}

        {/* Date strip */}
        <div className="px-2 pb-3 flex gap-1.5 overflow-x-auto" style={{ scrollbarWidth: "none", opacity: isNavigating ? 0.6 : 1, transition: "opacity 100ms" }}>
          {days.map(({ date, isSelected, isToday }) => {
            const [y, m, d] = date.split("-").map(Number);
            const dt = new Date(y, m - 1, d);
            return (
              <Link
                key={date}
                href={buildDateUrl(date)}
                replace
                prefetch={false}
                onClick={(e) => { e.preventDefault(); switchDate(date); }}
                className="flex-shrink-0 flex flex-col items-center justify-center px-3 py-2 rounded-xl min-w-[52px]"
                style={{
                  background: isSelected ? PRIMARY : (isToday ? "#FFF8F4" : "transparent"),
                  color:      isSelected ? "white"  : TEXT,
                  border:     isSelected ? "none"   : `1px solid ${isToday ? PRIMARY : BORDER}`,
                }}
              >
                <span className="text-[10px] opacity-70 leading-tight">{DOW_TH[dt.getDay()]}</span>
                <span className="text-base font-semibold leading-tight">{dt.getDate()}</span>
                {isToday && (
                  <span className="text-[8px] uppercase tracking-widest mt-0.5 leading-tight" style={{ opacity: isSelected ? 0.9 : 0.6 }}>
                    วันนี้
                  </span>
                )}
              </Link>
            );
          })}
        </div>
      </header>

      <div className="px-4 pt-3"><ScheduleTabs active="queue" branchId={activeBranchId} date={selectedDate} /></div>

      {/* ── Date headline ── */}
      <section className="px-5 pt-3 pb-2">
        <div className="flex items-start justify-between gap-3">
          <h1 className="text-lg font-medium" style={{ color: TEXT }}>{headline}</h1>
          {(paidRevenue > 0 || unpaidRevenue > 0 || pendingRevenue > 0) && (
            <div className="text-right">
              {paidRevenue > 0 && (
                <p className="text-sm font-semibold leading-tight" style={{ color: "#166534" }}>
                  จ่ายแล้ว ฿{(paidRevenue / 100).toLocaleString()}
                </p>
              )}
              {unpaidRevenue > 0 && (
                <p className="text-xs font-semibold leading-tight mt-0.5" style={{ color: "#B45309" }}>
                  ยังไม่ชำระ ฿{(unpaidRevenue / 100).toLocaleString()}
                </p>
              )}
              {pendingRevenue > 0 && (
                <p className="text-xs leading-tight mt-0.5" style={{ color: MUTED }}>
                  รอยืนยัน ฿{(pendingRevenue / 100).toLocaleString()}
                </p>
              )}
            </div>
          )}
        </div>
        <p className="text-xs mt-0.5" style={{ color: MUTED }}>
          {visibleBookings.length === 0 ? "ไม่มีนัด" : `${visibleBookings.length} นัด`}
          {paidCount > 0 && ` · ชำระแล้ว ${paidCount}`}
          {cancelledCount > 0 && ` · ยกเลิก ${cancelledCount}`}
        </p>
      </section>

      {/* ── Who's working — answer "is anyone free Saturday?" without leaving the queue ── */}
      <StaffRoster
        staff={roster}
        days={days.map((d) => d.date)}
        selectedDate={selectedDate}
        todayDate={todayDate}
        queueByName={queueByName}
        onPickDate={switchDate}
      />

      {/* ── Blocked ปิดรับจอง windows — created via the 🚫 button; shown here so
            they're visible and removable (they close online booking) ── */}
      {blockedSlots.length > 0 && (
        <section className="px-4 pb-1 space-y-2">
          {blockedSlots.map((bl) => (
            <div key={bl.id} className="flex items-center gap-3 rounded-2xl px-4 py-3"
              style={{ background: "#FFFBEB", border: "1px solid #FDE68A" }}>
              <span className="text-base flex-shrink-0">🚫</span>
              <div className="flex-1 min-w-0">
                <p className="text-sm font-semibold" style={{ color: "#92400E" }}>
                  ปิดรับจอง {bl.startTime}–{bl.endTime} · {bl.staffName ? `ช่าง${bl.staffName}` : "ทั้งร้าน"}
                </p>
                <p className="text-xs truncate" style={{ color: "#B45309" }}>
                  {bl.reason || "ลูกค้าจองออนไลน์ช่วงนี้ไม่ได้"}
                </p>
              </div>
              <button
                onClick={() => deleteBlock(bl)}
                disabled={deletingBlock === bl.id}
                className="flex items-center gap-1 text-xs font-semibold px-2.5 py-2 rounded-xl flex-shrink-0 disabled:opacity-50"
                style={{ color: "#991B1B", background: "white", border: "1px solid #FECACA" }}
              >
                {deletingBlock === bl.id
                  ? <RefreshCw size={13} className="animate-spin" />
                  : <Trash2 size={13} />} ลบ
              </button>
            </div>
          ))}
        </section>
      )}

      {/* ── Confirm-all-pending (one tap to confirm the whole day) ── */}
      {(() => {
        const pendingCount = bookings.filter((b) => b.status === "PENDING").length;
        if (pendingCount === 0) return null;
        return (
          <section className="px-4 pb-1">
            <button
              onClick={confirmAllPending}
              disabled={confirmingAll}
              className="w-full py-2.5 rounded-xl text-sm font-semibold flex items-center justify-center gap-2 disabled:opacity-50"
              style={{ background: "#ECFDF5", color: "#166534", border: "1px solid #86EFAC" }}
            >
              {confirmingAll ? <RefreshCw size={15} className="animate-spin" /> : <Check size={15} />}
              ยืนยันคิวทั้งหมด ({pendingCount})
            </button>
          </section>
        );
      })()}

      {/* ── Bookings list ── */}
      <section className="px-4 pb-6">
        {visibleBookings.length === 0 ? (
          <div className="rounded-2xl bg-white text-center py-12 px-5"
               style={{ border: `1.5px dashed ${BORDER}` }}>
            <div className="w-14 h-14 rounded-full flex items-center justify-center mx-auto mb-3"
                 style={{ background: "#FFF8F4" }}>
              <Sparkles size={22} style={{ color: PRIMARY }} />
            </div>
            <p className="text-sm font-medium mb-1" style={{ color: TEXT }}>ยังไม่มีนัดในวันนี้</p>
            <p className="text-xs" style={{ color: MUTED }}>
              แตะปุ่ม + เพื่อเพิ่มการจอง
            </p>
          </div>
        ) : (
          <ul className="space-y-1.5">
            {visibleBookings.map((b) => {
              const meta = STATUS_META[b.status];
              return (
                <li key={b.id}>
                  <Link
                    href={`/admin/m/${b.id}`}
                    prefetch={false}
                    className="block rounded-xl bg-white px-3 py-2.5 active:scale-[0.99]"
                    style={{ border: `1px solid ${BORDER}` }}
                  >
                    <div className="flex items-center gap-2.5">
                      {/* Time block */}
                      <div className="flex flex-col items-center justify-center flex-shrink-0" style={{ minWidth: 46 }}>
                        <span className="text-sm font-bold leading-none" style={{ color: PRIMARY }}>{b.startTime}</span>
                        <span className="text-[10px] mt-0.5 leading-none" style={{ color: MUTED }}>{b.endTime}</span>
                      </div>

                      {/* Divider */}
                      <div className="w-px self-stretch" style={{ background: BORDER }} />

                      {/* Details */}
                      <div className="flex-1 min-w-0">
                        {/* Row 1: name + status */}
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="text-sm font-semibold leading-tight truncate" style={{ color: TEXT }}>{b.customerName}</span>
                          <span className="text-[10px] px-1.5 py-0.5 rounded-full font-medium flex-shrink-0" style={{ background: meta.bg, color: meta.fg }}>{meta.label}</span>
                          {/* Desk check-in: customer arrived and is in the chair */}
                          {b.checkedInAt && b.status !== "COMPLETED" && (
                            <span className="text-[10px] px-1.5 py-0.5 rounded-full font-semibold flex-shrink-0 inline-flex items-center gap-0.5"
                              style={{ background: "#FFF8F4", color: PRIMARY, border: `1px solid #F3D9CE` }}>
                              <Clock size={8} />
                              กำลังทำ {new Date(b.checkedInAt).toLocaleTimeString("th-TH", { timeZone: "Asia/Bangkok", hour: "2-digit", minute: "2-digit" })}
                            </span>
                          )}
                          {b.memberStatus === "active" && (
                            <span className="text-[10px] px-1.5 py-0.5 rounded-full font-semibold flex-shrink-0 inline-flex items-center gap-0.5" style={{ background: "#F0FDF4", color: "#166534" }}>
                              <Sparkles size={8} />
                              {b.memberExpiresAt ? new Date(b.memberExpiresAt).toLocaleDateString("th-TH", { day: "numeric", month: "short" }) : "สมาชิก"}
                            </span>
                          )}
                          {b.cheeredBy.length > 0 && (
                            <span className="text-[10px] px-1.5 py-0.5 rounded-full font-semibold flex-shrink-0" style={{ background: "#FDF2F8", color: "#9D174D" }}>
                              📣 เชียร์ · {b.cheeredBy.join(", ")}
                            </span>
                          )}
                          {b.coupon && <CouponBadge coupon={b.coupon} />}
                          {b.heldMembership && (
                            <span className="text-[10px] px-1.5 py-0.5 rounded-full font-semibold flex-shrink-0" style={{ background: "#FEF3C7", color: "#92400E", border: "1px solid #F59E0B" }}>🎟 จ่ายแล้ว · รอเปิด</span>
                          )}
                          {b.memberStatus === "pending" && !b.heldMembership && (
                            <span className="text-[10px] px-1.5 py-0.5 rounded-full font-semibold flex-shrink-0" style={{ background: "#FFF7ED", color: "#9A3412" }}>รอเปิด</span>
                          )}
                          {b.packages.filter(p => !p.isPending).map(p => (
                            <span key={p.id} className="text-[10px] px-1.5 py-0.5 rounded-full font-semibold flex-shrink-0" style={{ background: "#EFF6FF", color: "#1D4ED8" }}>
                              {p.sku === "svc-buffet" ? "Buffet" : p.sku === "svc-pkg5" ? "5 ครั้ง" : p.sku === "svc-voucher-pjoli-1111" ? "บัตร PJOLI" : p.sku === "svc-prepaid" ? "ซื้อไว้แล้ว" : p.sku}
                              {p.usagesLeft != null && ` ·${p.usagesLeft}`}
                            </span>
                          ))}
                        </div>
                        {/* Row 2: service + staff + phone */}
                        <p className="text-[11px] mt-0.5 truncate" style={{ color: MUTED }}>
                          {b.serviceName}
                          {b.addonCount > 0 && ` +${b.addonCount}`}
                          <span className="mx-1">·</span>
                          <User size={9} className="inline mb-0.5" /> {b.staffName ?? "ไม่ระบุ"}
                          <span className="mx-1">·</span>
                          {b.customerPhone}
                        </p>
                      </div>

                      {/* Price — right-aligned, hidden for cancelled/no-show */}
                      {b.status !== "CANCELLED" && b.status !== "NO_SHOW" && (
                        <div className="flex-shrink-0 text-right pl-1 leading-tight">
                          {b.hasMemberDiscount && (
                            <span
                              className="text-[10px] line-through block"
                              style={{ color: MUTED }}
                            >
                              ฿{(b.totalPrice / 100).toLocaleString()}
                            </span>
                          )}
                          <span
                            className="text-xs font-semibold"
                            style={{ color: b.status === "COMPLETED" && b.isPaid ? "#166534" : MUTED }}
                          >
                            ฿{(b.displayPrice / 100).toLocaleString()}
                          </span>
                          {b.status === "COMPLETED" && !b.isPaid && (
                            <span className="text-[10px] font-semibold block" style={{ color: "#B45309" }}>
                              ยังไม่ชำระ
                            </span>
                          )}
                        </div>
                      )}
                    </div>
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      </div>

      {/* ── FABs ── */}
      {/* Secondary: block schedule */}
      <Link
        href={`/admin/m/block?branchId=${activeBranchId}&date=${selectedDate}`}
        prefetch={false}
        aria-label="ปิดช่วงเวลา"
        className="absolute z-10 rounded-full shadow-md flex items-center justify-center text-white"
        style={{
          background: "#374151",
          width: 44, height: 44,
          bottom: "calc(1.5rem + 56px + 12px)",
          right: "calc(1.5rem + 6px)",
        }}
      >
        <span className="text-sm font-bold">🚫</span>
      </Link>
      {/* Primary: new booking */}
      <Link
        href={`/admin/m/new?branchId=${activeBranchId}&date=${selectedDate}`}
        prefetch={false}
        aria-label="เพิ่มการจอง"
        className="absolute bottom-6 z-10 rounded-full shadow-lg flex items-center justify-center text-white"
        style={{
          background: PRIMARY,
          width: 56, height: 56,
          right: "1.5rem",
        }}
      >
        <Plus size={26} />
      </Link>

      {/* ── Push-booking-schedule-to-group sheet ── */}
      {showPushSheet && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center"
          style={{ background: "rgba(0,0,0,0.4)" }}
          onClick={() => { if (!pushingDay) setShowPushSheet(false); }}
        >
          <div className="w-full max-w-md bg-white rounded-t-2xl" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between px-5 py-4" style={{ borderBottom: `1px solid ${BORDER}` }}>
              <div>
                <p className="font-medium" style={{ color: TEXT }}>ส่งตารางจองเข้ากลุ่ม LINE</p>
                <p className="text-xs mt-0.5" style={{ color: MUTED }}>{activeBranch?.name ?? ""}</p>
              </div>
              <button onClick={() => { if (!pushingDay) setShowPushSheet(false); }} className="p-1" style={{ color: MUTED }}>
                <X size={18} />
              </button>
            </div>
            <div className="p-4 space-y-2">
              <p className="text-xs mb-1" style={{ color: MUTED }}>เลือกวันที่จะส่งให้ทีมในกลุ่ม</p>
              {(["today", "tomorrow"] as const).map((day) => (
                <button
                  key={day}
                  onClick={() => pushBookings(day)}
                  disabled={pushingDay != null}
                  className="w-full flex items-center justify-between gap-2 px-4 py-3.5 rounded-xl text-sm font-semibold disabled:opacity-60"
                  style={{ background: "#F0FDF4", color: "#166534", border: "1px solid #86EFAC" }}
                >
                  <span className="flex items-center gap-2">
                    <Send size={15} /> การจอง{day === "today" ? "วันนี้" : "พรุ่งนี้"}
                  </span>
                  {pushingDay === day && <Loader2 size={15} className="animate-spin" />}
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Push-result toast */}
      {pushToast && (
        <div className="fixed bottom-24 left-1/2 -translate-x-1/2 px-4 py-2 rounded-full text-sm text-white z-[60]"
          style={{ background: TEXT, boxShadow: "0 10px 30px rgba(0,0,0,0.2)" }}>
          {pushToast}
        </div>
      )}

      {/* ── Menu sheet ── */}
      {showMenu && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center"
          style={{ background: "rgba(0,0,0,0.4)" }}
          onClick={() => setShowMenu(false)}
        >
          <div
            className="w-full max-w-md bg-white rounded-t-2xl flex flex-col"
            style={{ maxHeight: "85vh" }}
            onClick={(e) => e.stopPropagation()}
          >
            {/* Header stays on screen — the sheet scrolls under it. */}
            <div className="flex items-center justify-between px-5 py-3 shrink-0" style={{ borderBottom: `1px solid ${BORDER}` }}>
              <p className="font-medium" style={{ color: TEXT }}>เมนู</p>
              <button onClick={() => setShowMenu(false)} aria-label="ปิดเมนู" className="p-2 -mr-2 rounded-full" style={{ color: TEXT, background: "#F5EEE8" }}>
                <X size={18} />
              </button>
            </div>
            <div className="overflow-y-auto px-4 pt-3 pb-6 space-y-4">
              {MENU_GROUPS.map(group => (
                <section key={group.title} className={group.main ? "rounded-2xl p-2.5 -mx-1" : undefined} style={group.main ? { background: "#FBF5F0" } : undefined}>
                  <p className="text-xs font-semibold mb-1.5 px-1" style={{ color: MUTED }}>{group.title}</p>
                  <div className="grid gap-1.5 grid-cols-4">
                    {group.items.map(item => {
                      const inner = (
                        <>
                          <span className={`${group.main ? "w-full max-w-14 aspect-square" : "w-11 h-11"} rounded-2xl flex items-center justify-center`} style={{ background: item.bg ?? (group.main ? "white" : "#F7F0EA"), color: item.color ?? (group.main ? "#8B1D24" : TEXT) }}>
                            <item.icon size={group.main ? 24 : 20} />
                          </span>
                          <span className="text-xs leading-tight text-center" style={{ color: TEXT }}>{item.label}</span>
                        </>
                      );
                      return item.action === "push" ? (
                        <button key={item.label} type="button" onClick={() => { setShowMenu(false); setShowPushSheet(true); }}
                          className="flex flex-col items-center gap-1 py-2 rounded-xl active:bg-stone-100">{inner}</button>
                      ) : (
                        <Link key={item.label} href={item.href!} prefetch={false}
                          className="flex flex-col items-center gap-1 py-2 rounded-xl active:bg-stone-100">{inner}</Link>
                      );
                    })}
                  </div>
                </section>
              ))}
              <div className="flex gap-2 pt-1">
                <Link href="/admin" className="flex-1 flex items-center justify-center gap-2 py-2.5 rounded-xl text-xs" style={{ border: `1px solid ${BORDER}`, color: TEXT }}>
                  <Clock size={14} style={{ color: MUTED }} /> หน้าแอดมินแบบเต็ม
                </Link>
                <button onClick={handleLogout} className="flex-1 flex items-center justify-center gap-2 py-2.5 rounded-xl text-xs" style={{ border: "1px solid #FECACA", color: "#991B1B" }}>
                  <LogOut size={14} /> ออกจากระบบ
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </main>
  );
}
