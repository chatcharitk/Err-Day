"use client";

import Image from "next/image";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AlertCircle, CalendarDays, Check, Clock3, CreditCard, MapPin, Sparkles, Trash2, Vote, X } from "lucide-react";
import { useLiff } from "@/hooks/useLiff";
import { useLang } from "@/components/LanguageProvider";
import { LangSwitcher } from "@/components/LangSwitcher";
import { RescheduleModal, type ReschedulableBooking } from "@/app/my-bookings/MyBookingsClient";
import { useSeasonalTheme } from "@/hooks/useSeasonalTheme";
import { tarotImagePath } from "@/lib/seasonal-theme";
import { useHairFortune } from "@/hooks/useHairFortune";
import BrandLogo from "@/components/BrandLogo";
import { ChristmasTree, FairyLights, Snow } from "@/components/ChristmasDecor";
import { Fireworks, Goat } from "@/components/NewYearDecor";
import { Cobweb, HalloweenBats, Pumpkin } from "@/components/HalloweenDecor";
import { VOTE_EVENT, candidateInitial, votePhaseAt } from "@/lib/staff-vote";
import CouponWallet from "@/components/CouponWallet";
import HairFortune from "@/components/HairFortune";

type Tab = "home" | "book" | "history" | "tarot" | "vote";
type VoteCandidate = { id: string; name: string; photoUrl: string | null };
type VoteState = { event: { phase: "upcoming" | "open" | "closed" }; candidates: VoteCandidate[]; canVote: boolean; myVote: { candidateId: string } | null };
type Branch = { id: string; name: string; address: string; phone: string; bookingEnabled: boolean };
type Booking = ReschedulableBooking & {
  status: string;
  branch: { name: string; phone?: string | null };
  service: { id: string; name: string; nameTh: string; category?: string | null };
};
type MembershipData = {
  membership?: { label?: string | null; expiresAt?: string | null; isExpired?: boolean } | null;
  packages?: Array<{ id: string; nameTh: string; memberPricing?: boolean; exceptWash?: boolean; expiresAt: string; usagesUsed: number; usagesLeft: number | null; usageLimit: number }>;
};
type Customer = { name: string; nickname?: string | null; phone: string; dateOfBirth?: string | null };

const STATUS: Record<"th" | "en", Record<string, string>> = {
  th: { PENDING: "รอยืนยัน", CONFIRMED: "ยืนยันแล้ว", COMPLETED: "เสร็จสิ้น", CANCELLED: "ยกเลิกแล้ว", NO_SHOW: "ไม่มาตามนัด" },
  en: { PENDING: "Pending", CONFIRMED: "Confirmed", COMPLETED: "Completed", CANCELLED: "Cancelled", NO_SHOW: "No-show" },
};

const HUB_UI = {
  th: {
    loginIntro: "พื้นที่สำหรับลูกค้า err.day", loginTitle: "เข้าสู่ระบบเพื่อดูสมาชิก การจอง และบริการของคุณ", loginButton: "เข้าสู่ระบบด้วย LINE", loginNote: "เราใช้ LINE เพื่อยืนยันตัวตนและแสดงข้อมูลของคุณอย่างปลอดภัย",
    preparing: "กำลังเตรียมพื้นที่ของคุณ...", loading: "กำลังโหลดข้อมูลของคุณ...", loadFailed: "โหลดข้อมูลไม่สำเร็จ", retry: "ลองใหม่",
    hello: "สวัสดี", active: "ใช้งานได้", expired: "หมดอายุ", member: "สมาชิก err.day",
    daysLeft: "สมาชิกเหลืออีก", timeLeft: "เหลืออีก", exceptWash: "ราคาสมาชิก", exceptWashText: "ทำสีและทรีตเมนต์ ทุกสาขา (ยกเว้นสระไดร์)", days: "วัน", expires: "หมดอายุ", noExpiry: "ไม่กำหนด", uses: "ครั้ง", usesRemaining: "ครั้งที่ยังใช้ได้", totalUses: "ทั้งหมด", usedUses: "ใช้ไปแล้ว", unlimitedUses: "ใช้ได้ไม่จำกัด", memberPricing: "พร้อมสิทธิ์ราคาสมาชิก",
    noPlan: "ยังไม่มีสมาชิกหรือแพ็กเกจ", noPlanText: "สมัครสมาชิกเพื่อรับราคาพิเศษและสิทธิประโยชน์จาก err.day", viewPlans: "สมัครสมาชิก",
    book: "จองคิว", bookHint: "เลือกสาขาและเวลาที่สะดวก", startBooking: "เริ่มจอง",
    next: "นัดหมายถัดไป", viewAll: "ดูทั้งหมด", manage: "จัดการนัดหมาย", cancel: "ยกเลิกนัดหมาย", noUpcoming: "ยังไม่มีนัดหมายที่กำลังจะมาถึง", bookNow: "จองคิวเลย",
    tarotNew: "หมอแมวรอทายผมอยู่", tarotNewHint: "แตะเปิดไพ่ฟรี วันละใบ", tarotOpened: "แตะเพื่ออ่านอีกครั้ง", soon: "เร็ว ๆ นี้",
    chooseBranch: "เลือกสาขาเพื่อจองคิว", chooseBranchHint: "เลือกสาขาที่สะดวก แล้วทำรายการจองในขั้นตอนถัดไป", chooseThisBranch: "เลือกสาขานี้",
    history: "จัดการการจอง", historyHint: "ดูและแก้ไขนัดหมายที่กำลังจะมาถึง พร้อมตรวจสอบประวัติการจอง", upcomingSection: "การจองที่กำลังจะมาถึง", historySection: "ประวัติการจอง", noHistory: "ยังไม่มีประวัติการจอง",
    memberTab: "สมาชิก", bookTab: "จองคิว", historyTab: "จัดการการจอง", tarotTab: "ดวงผม",
    cancelTitle: "ยืนยันการยกเลิกนัดหมาย?", cancelText: "นัดหมายนี้จะถูกยกเลิกและไม่สามารถย้อนกลับได้", keep: "เก็บนัดหมายไว้", confirmCancel: "ยืนยันยกเลิก", cancelling: "กำลังยกเลิก...",
    contactTitle: "กรุณาติดต่อแอดมิน", contactText: "ไม่สามารถยกเลิกออนไลน์ภายใน 30 นาทีก่อนเวลานัด กรุณาติดต่อร้านเพื่อขอความช่วยเหลือ", close: "ปิด", call: "โทรหาร้าน",
    cancelError: "ไม่สามารถยกเลิกนัดหมายได้ กรุณาลองใหม่อีกครั้ง",
  },
  en: {
    loginIntro: "Your err.day space", loginTitle: "Sign in to view your membership, bookings, and services.", loginButton: "Sign in with LINE", loginNote: "We use LINE to verify your identity and display your information securely.",
    preparing: "Preparing your space...", loading: "Loading your information...", loadFailed: "Unable to load your information", retry: "Try again",
    hello: "Hello", active: "Active", expired: "Expired", member: "err.day Member",
    daysLeft: "Membership remaining", timeLeft: "Time left", exceptWash: "Member prices", exceptWashText: "Colour and treatments, every branch (not wash & blow-dry)", days: "days", expires: "Expires", noExpiry: "No expiry", uses: "uses", usesRemaining: "uses remaining", totalUses: "total", usedUses: "used", unlimitedUses: "Unlimited uses", memberPricing: "Member pricing included",
    noPlan: "No membership or package yet", noPlanText: "Join to enjoy member pricing and err.day benefits.", viewPlans: "Become a member",
    book: "Book an appointment", bookHint: "Choose a branch and convenient time", startBooking: "Book now",
    next: "Next appointment", viewAll: "View all", manage: "Manage appointment", cancel: "Cancel appointment", noUpcoming: "You have no upcoming appointments", bookNow: "Book now",
    tarotNew: "Dr. Meow is waiting for you", tarotNewHint: "Open one free card a day", tarotOpened: "Tap to read it again", soon: "Coming soon",
    chooseBranch: "Choose a branch", chooseBranchHint: "Select your preferred branch to continue booking.", chooseThisBranch: "Choose this branch",
    history: "Manage bookings", historyHint: "View and edit upcoming appointments, and review booking history.", upcomingSection: "Upcoming bookings", historySection: "Booking history", noHistory: "No booking history yet",
    memberTab: "Member", bookTab: "Book", historyTab: "Manage bookings", tarotTab: "Fortune",
    cancelTitle: "Cancel this appointment?", cancelText: "This appointment will be cancelled and cannot be restored.", keep: "Keep appointment", confirmCancel: "Cancel appointment", cancelling: "Cancelling...",
    contactTitle: "Please contact the salon", contactText: "Online cancellation is unavailable within 30 minutes of your appointment. Please contact the salon for assistance.", close: "Close", call: "Call salon",
    cancelError: "We couldn’t cancel this appointment. Please try again.",
  },
} as const;

const VOTE_UI = {
  th: {
    tab: "โหวต", banner: "Halloween Staff Challenge", bannerOpen: "ร่วมโหวตพนักงานที่แต่งตัวสุดปัง", bannerSoon: "เปิดโหวต 17 ต.ค. 2569", bannerVoted: "วันนี้โหวตแล้ว พรุ่งนี้โหวตได้อีกนะคะ",
    title: "โหวตพนักงานสุดปัง", sub: "เลือกลุคฮาโลวีนที่คุณชอบที่สุด · โหวตได้วันละ 1 ครั้ง", soon: "เปิดโหวต 17 ต.ค. 2569", closed: "ปิดโหวตแล้ว ขอบคุณที่ร่วมสนุกค่ะ",
    vote: "โหวตคนนี้", confirmTitle: "ยืนยันการโหวต?", confirmText: "โหวตได้วันละ 1 ครั้ง ยืนยันแล้วเปลี่ยนไม่ได้ พรุ่งนี้กลับมาโหวตใหม่ได้", confirm: "ยืนยันโหวต", cancel: "ยกเลิก", sending: "กำลังโหวต...",
    thanks: "ขอบคุณที่โหวตค่ะ 💛 พรุ่งนี้มาโหวตกันใหม่นะ", yours: "โหวตวันนี้", notLinked: "กรุณาจองคิวหรือสมัครสมาชิกเพื่อเชื่อมบัญชี LINE ก่อนโหวต", none: "ยังไม่มีรายชื่อ", failed: "โหวตไม่สำเร็จ กรุณาลองใหม่",
  },
  en: {
    tab: "Vote", banner: "Halloween Staff Challenge", bannerOpen: "Vote for your favourite Halloween look", bannerSoon: "Voting opens 17 Oct 2026", bannerVoted: "Voted today — come back tomorrow!",
    title: "Vote for your favourite", sub: "Pick the Halloween look you love most · one vote per day", soon: "Voting opens 17 Oct 2026", closed: "Voting has closed. Thanks for joining in!",
    vote: "Vote", confirmTitle: "Confirm your vote?", confirmText: "You get one vote per day and it can't be changed. Come back tomorrow to vote again.", confirm: "Confirm vote", cancel: "Cancel", sending: "Voting...",
    thanks: "Thank you for voting 💛 See you tomorrow!", yours: "Today's vote", notLinked: "Please book or join as a member to link your LINE account before voting.", none: "No candidates yet", failed: "Couldn't submit your vote. Please try again.",
  },
} as const;

function displayDate(value: string, lang: "th" | "en") {
  return new Intl.DateTimeFormat(lang === "th" ? "th-TH" : "en-GB", { dateStyle: "long" }).format(new Date(value));
}

function daysUntil(value?: string | null) {
  if (!value) return 0;
  return Math.max(0, Math.ceil((new Date(value).getTime() - Date.now()) / 86_400_000));
}

function bookingStartsAt(dateValue: string, startTime: string) {
  const localDate = dateValue.slice(0, 10);
  const localTime = startTime.length === 5 ? `${startTime}:00` : startTime;
  return Date.parse(`${localDate}T${localTime}+07:00`);
}

export default function CustomerHub({ branches }: { branches: Branch[] }) {
  const searchParams = useSearchParams();
  const liff = useLiff();
  const { lang } = useLang();
  const u = HUB_UI[lang];
  const fortune = useHairFortune(liff.profile?.userId);
  const season = useSeasonalTheme();
  const halloween = season === "halloween";
  const christmas = season === "christmas";
  const newYear = season === "newyear";
  const hubClass = `customer-hub${season ? ` theme-${season}` : ""}`;
  const [openedAt] = useState(() => Date.now());
  const scrollRef = useRef<HTMLDivElement>(null);
  // ?tab=book / ?tab=vote / ?tab=tarot deep-link a tab (e.g. https://liff.line.me/<id>/?tab=vote).
  // LIFF delivers the query after the hub has mounted (liff.state → router.replace),
  // so follow later changes of the param too, not just the first render.
  const tabParam = searchParams.get("tab");
  const linkedTab = (t: string | null): Tab | null => t === "book" || t === "vote" || t === "tarot" ? t : null;
  const [tab, setTab] = useState<Tab>(() => linkedTab(tabParam) ?? "home");
  const [seenTabParam, setSeenTabParam] = useState(tabParam);
  if (tabParam !== seenTabParam) {
    setSeenTabParam(tabParam);
    const t = linkedTab(tabParam);
    if (t) setTab(t);
  }
  const [customer, setCustomer] = useState<Customer | null>(null);
  const [membership, setMembership] = useState<MembershipData | null>(null);
  const [bookings, setBookings] = useState<Booking[]>([]);
  const [dataLoading, setDataLoading] = useState(true);
  const [dataError, setDataError] = useState("");
  const [cancelDialog, setCancelDialog] = useState<"confirm" | "contact" | null>(null);
  const [cancelBusy, setCancelBusy] = useState(false);
  const [cancelError, setCancelError] = useState("");
  const [cancelTarget, setCancelTarget] = useState<Booking | null>(null);
  const [editing, setEditing] = useState<Booking | null>(null);
  const vu = VOTE_UI[lang];
  const votePhase = votePhaseAt();
  // Hidden from customers until voting opens (17 Oct). The team can preview early
  // with `?vote=preview` on the hub URL (sticks for the browser tab); voting itself
  // stays refused by the API until the window opens.
  const [votePreview, setVotePreview] = useState(false);
  useEffect(() => {
    let on = false;
    try {
      const param = new URLSearchParams(window.location.search).get("vote");
      if (param === "preview") sessionStorage.setItem("errday-vote-preview", "1");
      else if (param === "off") sessionStorage.removeItem("errday-vote-preview");
      on = sessionStorage.getItem("errday-vote-preview") === "1";
    } catch { /* storage blocked — no preview */ }
    // eslint-disable-next-line react-hooks/set-state-in-effect -- client-only URL read
    setVotePreview(on);
  }, []);
  const showVote = votePhase === "open" || votePreview;
  const [voteState, setVoteState] = useState<VoteState | null>(null);
  const [voteTarget, setVoteTarget] = useState<VoteCandidate | null>(null);
  const [voteBusy, setVoteBusy] = useState(false);
  const [voteError, setVoteError] = useState("");

  const callVote = useCallback(async (candidateId?: string) => {
    if (!liff.accessToken) return null;
    const res = await fetch("/api/vote", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ lineAccessToken: liff.accessToken, ...(votePreview ? { preview: true } : {}), ...(candidateId ? { candidateId } : {}) }),
    });
    return { ok: res.ok, status: res.status, data: await res.json().catch(() => ({})) };
  }, [liff.accessToken, votePreview]);

  useEffect(() => {
    if (!showVote || !liff.accessToken) return;
    let alive = true;
    void callVote().then(r => { if (alive && r?.ok) setVoteState(r.data as VoteState); }).catch(() => {});
    return () => { alive = false; };
  }, [callVote, showVote, liff.accessToken]);

  async function castVote() {
    if (!voteTarget || voteBusy) return;
    setVoteBusy(true); setVoteError("");
    try {
      const r = await callVote(voteTarget.id);
      if (r?.ok || r?.data?.myVote) setVoteState(r.data as VoteState);
      else setVoteError(r?.data?.message || vu.failed);
      if (r?.ok || r?.status === 409) setVoteTarget(null);
    } catch { setVoteError(vu.failed); } finally { setVoteBusy(false); }
  }

  const loadCustomerData = useCallback(async () => {
    if (!liff.accessToken) return;
    setDataLoading(true);
    setDataError("");
    try {
      const response = await fetch("/api/customer/hub", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ lineAccessToken: liff.accessToken }),
      });
      if (!response.ok) throw new Error("customer_data_unavailable");
      const data = await response.json();
      setCustomer(data.customer);
      setMembership({ membership: data.membership, packages: data.packages });
      setBookings(data.bookings ?? []);
    } catch {
      setDataError("ไม่สามารถโหลดข้อมูลสมาชิกและการจองได้ กรุณาลองใหม่อีกครั้ง");
    } finally {
      setDataLoading(false);
    }
  }, [liff.accessToken]);

  useEffect(() => {
    const timer = window.setTimeout(() => void loadCustomerData(), 0);
    return () => window.clearTimeout(timer);
  }, [loadCustomerData]);

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: 0 });
  }, [tab]);

  const upcomingBookings = useMemo(() => bookings
    .filter(b => {
      const startsAt = bookingStartsAt(b.date, b.startTime);
      return !["CANCELLED", "COMPLETED", "NO_SHOW"].includes(b.status)
        && Number.isFinite(startsAt)
        && startsAt >= openedAt;
    })
    .sort((a, b) => bookingStartsAt(a.date, a.startTime) - bookingStartsAt(b.date, b.startTime)), [bookings, openedAt]);
  const upcoming = upcomingBookings[0];
  const historicalBookings = useMemo(() => bookings
    .filter(b => !upcomingBookings.some(item => item.id === b.id))
    .sort((a, b) => bookingStartsAt(b.date, b.startTime) - bookingStartsAt(a.date, a.startTime)), [bookings, upcomingBookings]);
  // Tickets and packages first, then a prices-only entitlement.
  const packages = [...(membership?.packages ?? [])].sort((a, b) => Number(!!a.exceptWash) - Number(!!b.exceptWash));
  const displayName = customer?.nickname || customer?.name?.split(" ")[0] || liff.profile?.displayName || "คุณ";

  function requestCancellation(booking: Booking) {
    setCancelError("");
    setCancelTarget(booking);
    const remaining = bookingStartsAt(booking.date, booking.startTime) - Date.now();
    setCancelDialog(remaining <= 30 * 60 * 1000 ? "contact" : "confirm");
  }

  async function confirmCancellation() {
    if (!cancelTarget || !liff.profile?.userId) return;
    setCancelBusy(true);
    setCancelError("");
    try {
      const response = await fetch(`/api/customer/bookings/${encodeURIComponent(cancelTarget.id)}?lineUserId=${encodeURIComponent(liff.profile.userId)}`, { method: "DELETE" });
      const data = await response.json().catch(() => ({}));
      if (response.status === 409 && data.error === "cancellation_cutoff") {
        setCancelDialog("contact");
        return;
      }
      if (!response.ok) throw new Error("cancel_failed");
      setCancelDialog(null);
      setCancelTarget(null);
      await loadCustomerData();
    } catch {
      setCancelError(u.cancelError);
    } finally {
      setCancelBusy(false);
    }
  }

  if (!liff.ready) return <div className="hub-loading"><span /><p>{u.preparing}</p></div>;
  if (!liff.isLoggedIn || !liff.profile) return (
    <main className={`${hubClass} hub-login`}>
      <header className="hub-header">{halloween && <HalloweenBats />}{christmas && <Snow />}{newYear && <Fireworks scene="header" />}<BrandLogo light className="hub-logo" /><LangSwitcher /></header>
      <section>
        <span className="login-mark">LINE</span>
        <p>{u.loginIntro}</p>
        <h1>{u.loginTitle}</h1>
        <button type="button" onClick={liff.login}>{u.loginButton}</button>
        <small>{u.loginNote}</small>
      </section>
    </main>
  );
  if (dataLoading) return <div className="hub-loading"><span /><p>{u.loading}</p></div>;
  if (dataError) return (
    <main className={`${hubClass} hub-error-state`}>
      <span>!</span><h1>{u.loadFailed}</h1><p>{dataError}</p>
      <button type="button" onClick={() => void loadCustomerData()}>{u.retry}</button>
    </main>
  );

  return (
    <main className={hubClass}>
      <header className="hub-header">
        {halloween && <HalloweenBats />}
        {christmas && <Snow />}
        {newYear && <Fireworks scene="header" />}
        <BrandLogo light className="hub-logo" />
        <div className="hub-profile">
          <LangSwitcher />
          {liff.isLoggedIn && <span className="line-pill"><i /> LINE</span>}
        </div>
      </header>

      <div className="hub-scroll" ref={scrollRef}>
        {tab === "home" && <>
          <section className="welcome">
            {halloween && <><Cobweb className="hw-cobweb" /><Pumpkin className="hw-pumpkin" /></>}
            {christmas && <><Snow /><FairyLights /><ChristmasTree className="xm-tree" /></>}
            {newYear && <><Fireworks scene="welcome" /><Goat className="ny-goat" /></>}
            <div className="welcome-copy"><p>{halloween ? "HALLOWEEN MONTH" : christmas ? "HAPPY HOLIDAYS" : newYear ? "HAPPY NEW YEAR 2027" : "WELCOME BACK"}</p><h1>{u.hello} {displayName}</h1>{customer?.phone && <span>{customer.phone}</span>}</div>
            {liff.profile.pictureUrl ? <Image src={liff.profile.pictureUrl} alt="" width={64} height={64} className="hub-avatar welcome-avatar" unoptimized /> : <span className="hub-avatar hub-initial welcome-avatar">{displayName[0]}</span>}
          </section>
          <div className="welcome-wave" />
          <section className="hub-section entitlement">
            {membership?.membership && <div className="member-card">
              <span className="foil" /><div className="card-top"><div><small>ERR.DAY MEMBER</small><h2>{membership.membership.label || u.member}</h2></div><b>{membership.membership.isExpired ? u.expired : u.active}</b></div>
              <div className="card-stats"><div><small>{u.daysLeft}</small><strong>{daysUntil(membership.membership.expiresAt)}<em> {u.days}</em></strong></div><div><small>{u.expires}</small><span>{membership.membership.expiresAt ? displayDate(membership.membership.expiresAt, lang) : u.noExpiry}</span></div></div>
            </div>}
            {packages.map((p) => p.exceptWash ? (
              <div key={p.id} className="package-card"><small>ERR.DAY MEMBER PRICE</small><h2>{u.exceptWash}</h2><p className="text-sm mt-1">{u.exceptWashText}</p><div className="card-stats"><div><small>{u.timeLeft}</small><strong>{daysUntil(p.expiresAt)}<em> {u.days}</em></strong></div><span>{u.expires} {displayDate(p.expiresAt, lang)}</span></div></div>
            ) : (
              <div key={p.id} className="package-card"><small>ERR.DAY PACKAGE{p.memberPricing !== false && <> · {u.memberPricing}</>}</small><h2>{p.nameTh}</h2><div className="card-stats"><div>{p.usagesLeft !== null ? <><small>{u.usesRemaining}</small><strong>{p.usagesLeft}<em> {u.uses}</em></strong><small>{u.totalUses} {p.usageLimit} {u.uses} · {u.usedUses} {p.usagesUsed} {u.uses}</small></> : <><small>{u.unlimitedUses}</small><strong>{p.usagesUsed}<em> {u.uses}</em></strong><small>{u.usedUses}</small></>}</div><span>{u.expires} {displayDate(p.expiresAt, lang)}</span></div></div>
            ))}
            {!membership?.membership && packages.length === 0 && <div className="empty-card"><small>ERR.DAY MEMBER</small><h2>{u.noPlan}</h2><p>{u.noPlanText}</p><Link href="/liff/membership/signup">{u.viewPlans}</Link></div>}
          </section>

          <section className="hub-section booking-priority">
            <button type="button" onClick={() => setTab("book")}>
              <span className="booking-icon"><CalendarDays /></span>
              <span><strong>{u.book}</strong><small>{u.bookHint}</small></span>
              <b>{u.startBooking} <span aria-hidden="true">›</span></b>
            </button>
          </section>

          {showVote && <section className="hub-section vote-banner-wrap">
            <button type="button" className="vote-banner" onClick={() => setTab("vote")}>
              <span className="vote-banner-icon"><Pumpkin /></span>
              <span><small>🎃 {vu.banner}</small><strong>{voteState?.myVote ? vu.bannerVoted : votePhase === "open" ? vu.bannerOpen : vu.bannerSoon}</strong></span>
              <b>›</b>
            </button>
          </section>}

          <section className="hub-section"><button type="button" className="tarot-teaser" onClick={() => setTab("tarot")}>
            <span className="mini-card">{fortune.card ? <Image src={tarotImagePath(fortune.card.image, season)} alt="" width={54} height={86} /> : <Sparkles />}</span>
            <span><small>{u.tarotTab}</small><strong>{fortune.card ? fortune.card.title[lang] : u.tarotNew}</strong><em>{fortune.card ? u.tarotOpened : u.tarotNewHint}</em></span><b>›</b>
          </button></section>

          <CouponWallet accessToken={liff.accessToken} lang={lang} />

          <section className="hub-section"><div className="section-heading"><div><h2>{u.next}</h2><p>Next appointment</p></div><button onClick={() => setTab("history")}>{u.viewAll}</button></div>
            {upcoming ? <article className="appointment"><div className="appointment-title"><div><h3>{lang === "th" ? upcoming.service.nameTh || upcoming.service.name : upcoming.service.name}</h3><p>{upcoming.service.category}</p></div><span>{STATUS[lang][upcoming.status] || upcoming.status}</span></div><p><MapPin /> {upcoming.branch.name}</p><p><CalendarDays /> {displayDate(upcoming.date, lang)}</p><p><Clock3 /> {upcoming.startTime} — {upcoming.endTime} {lang === "th" ? "น." : ""}</p><div className="appointment-actions"><button className="manage-appointment" type="button" onClick={() => setEditing(upcoming)}>{u.manage}</button><button type="button" onClick={() => requestCancellation(upcoming)}><Trash2 />{u.cancel}</button></div></article> : <div className="empty-appointment"><CalendarDays /><p>{u.noUpcoming}</p><button onClick={() => setTab("book")}>{u.bookNow}</button></div>}
          </section>

        </>}

        {tab === "book" && <section className="hub-section tab-page"><small>BOOK AN APPOINTMENT</small><h1>{u.chooseBranch}</h1><p>{u.chooseBranchHint}</p><div className="branch-list">{branches.map(branch => <article key={branch.id}><div><h2>{branch.name}</h2><p><MapPin /> {branch.address}</p></div>{branch.bookingEnabled ? <Link href={`/book/${branch.id}`}>{u.chooseThisBranch}</Link> : <span>{u.soon}</span>}</article>)}</div></section>}

        {tab === "history" && <section className="hub-section tab-page manage-bookings-page"><small>MANAGE BOOKINGS</small><h1>{u.history}</h1><p>{u.historyHint}</p>
          <h2 className="manage-section-title">{u.upcomingSection}</h2>
          <div className="manage-upcoming-list">{upcomingBookings.length ? upcomingBookings.map(b => <article className="appointment" key={b.id}><div className="appointment-title"><div><h3>{lang === "th" ? b.service.nameTh || b.service.name : b.service.name}</h3><p>{b.service.category}</p></div><span>{STATUS[lang][b.status] || b.status}</span></div><p><MapPin /> {b.branch.name}</p><p><CalendarDays /> {displayDate(b.date, lang)}</p><p><Clock3 /> {b.startTime} — {b.endTime} {lang === "th" ? "น." : ""}</p><div className="appointment-actions"><button className="manage-appointment" type="button" onClick={() => setEditing(b)}>{u.manage}</button><button type="button" onClick={() => requestCancellation(b)}><Trash2 />{u.cancel}</button></div></article>) : <div className="empty-appointment"><CalendarDays /><p>{u.noUpcoming}</p><button onClick={() => setTab("book")}>{u.bookNow}</button></div>}</div>
          <h2 className="manage-section-title history-heading">{u.historySection}</h2>
          <div className="history-list">{historicalBookings.length ? historicalBookings.map(b => <article key={b.id}><div><h2>{lang === "th" ? b.service.nameTh || b.service.name : b.service.name}</h2><p>{b.branch.name}</p><p>{displayDate(b.date, lang)} · {b.startTime} {lang === "th" ? "น." : ""}</p></div><span>{STATUS[lang][b.status] || b.status}</span></article>) : <div className="empty-appointment"><Clock3 /><p>{u.noHistory}</p></div>}</div>
        </section>}

        {tab === "vote" && <section className="vote-page">
          <div className="vote-title"><span>🎃 {VOTE_EVENT.titleTh.toUpperCase()}</span><h1>{vu.title}</h1><p>{vu.sub}</p></div>
          {votePhase === "closed" && <p className="vote-note">{vu.closed}</p>}
          {votePreview && votePhase !== "open" && <p className="vote-note">🔒 โหมดทดลองสำหรับทีมงาน — ลูกค้ายังไม่เห็นหน้านี้ · {vu.soon}</p>}
          {voteState && !voteState.canVote && votePhase === "open" && <p className="vote-note">{vu.notLinked}</p>}
          {voteState?.myVote && <p className="vote-thanks"><Check /> {vu.thanks}</p>}
          {voteError && <p className="reading-error" role="alert">{voteError}</p>}
          <div className="vote-grid">{(voteState?.candidates ?? []).map(c => {
            const mine = voteState?.myVote?.candidateId === c.id;
            const locked = votePhase !== "open" || !voteState?.canVote || !!voteState?.myVote;
            return <article key={c.id} className={mine ? "vote-card mine" : "vote-card"}>
              <div className="vote-photo">{c.photoUrl
                // eslint-disable-next-line @next/next/no-img-element
                ? <img src={c.photoUrl} alt={c.name} loading="lazy" />
                : <span>{candidateInitial(c.name)}</span>}{mine && <i><Check /></i>}</div>
              <h3>{c.name}</h3>
              {mine ? <em>{vu.yours}</em> : <button type="button" disabled={locked} onClick={() => { setVoteError(""); setVoteTarget(c); }}>{vu.vote}</button>}
            </article>;
          })}</div>
          {voteState && voteState.candidates.length === 0 && <p className="vote-note">{vu.none}</p>}
        </section>}

        {tab === "tarot" && <HairFortune userId={liff.profile.userId} lang={lang} fortune={fortune} onBook={() => setTab("book")} />}
      </div>

      {editing && liff.profile && <RescheduleModal
        booking={editing}
        branches={branches}
        lineUserId={liff.profile.userId}
        lang={lang}
        onClose={() => setEditing(null)}
        onSaved={() => {
          setEditing(null);
          void loadCustomerData();
        }}
      />}

      {cancelDialog && cancelTarget && <div className="hub-dialog-backdrop" role="presentation" onClick={() => { if (!cancelBusy) { setCancelDialog(null); setCancelTarget(null); } }}>
        <section className="hub-dialog" role="dialog" aria-modal="true" aria-labelledby="cancel-dialog-title" onClick={(event) => event.stopPropagation()}>
          <button className="hub-dialog-close" type="button" aria-label={u.close} onClick={() => { setCancelDialog(null); setCancelTarget(null); }} disabled={cancelBusy}><X /></button>
          <span className={`hub-dialog-icon ${cancelDialog === "contact" ? "contact" : "cancel"}`}><AlertCircle /></span>
          <h2 id="cancel-dialog-title">{cancelDialog === "contact" ? u.contactTitle : u.cancelTitle}</h2>
          <p>{cancelDialog === "contact" ? u.contactText : u.cancelText}</p>
          {cancelError && <p className="hub-dialog-error" role="alert">{cancelError}</p>}
          {cancelDialog === "contact" ? <div className="hub-dialog-actions">
            {cancelTarget.branch.phone && <a className="dialog-primary" href={`tel:${cancelTarget.branch.phone}`}>{u.call} · {cancelTarget.branch.phone}</a>}
            <button type="button" onClick={() => { setCancelDialog(null); setCancelTarget(null); }}>{u.close}</button>
          </div> : <div className="hub-dialog-actions split">
            <button type="button" onClick={() => { setCancelDialog(null); setCancelTarget(null); }} disabled={cancelBusy}>{u.keep}</button>
            <button className="dialog-danger" type="button" onClick={() => void confirmCancellation()} disabled={cancelBusy}>{cancelBusy ? u.cancelling : u.confirmCancel}</button>
          </div>}
        </section>
      </div>}

      {voteTarget && <div className="hub-dialog-backdrop" role="presentation" onClick={() => { if (!voteBusy) setVoteTarget(null); }}>
        <section className="hub-dialog" role="dialog" aria-modal="true" aria-labelledby="vote-dialog-title" onClick={(event) => event.stopPropagation()}>
          <button className="hub-dialog-close" type="button" aria-label={u.close} onClick={() => setVoteTarget(null)} disabled={voteBusy}><X /></button>
          <span className="hub-dialog-icon contact"><Vote /></span>
          <h2 id="vote-dialog-title">{vu.confirmTitle}</h2>
          <p><b>{voteTarget.name}</b><br />{vu.confirmText}</p>
          <div className="hub-dialog-actions split">
            <button type="button" onClick={() => setVoteTarget(null)} disabled={voteBusy}>{vu.cancel}</button>
            <button className="dialog-primary" type="button" onClick={() => void castVote()} disabled={voteBusy}>{voteBusy ? vu.sending : vu.confirm}</button>
          </div>
        </section>
      </div>}

      <nav className={`hub-tabs${showVote ? " five" : ""}`} aria-label={lang === "th" ? "เมนูลูกค้า" : "Customer menu"}>{[
        ["home", CreditCard, u.memberTab], ["book", CalendarDays, u.bookTab], ["history", Clock3, u.historyTab], ["tarot", Sparkles, u.tarotTab],
        ...(showVote ? [["vote", Vote, vu.tab]] : []),
      ].map(([id, Icon, label]) => {
        const dot = id === "tarot" && !fortune.card; // today's card is still waiting
        return <button type="button" key={String(id)} onClick={() => setTab(id as Tab)} className={`${tab === id ? "active " : ""}${id === "book" ? "booking-tab" : ""}`} aria-current={tab === id ? "page" : undefined} aria-label={dot ? `${label} · ${u.tarotNew}` : String(label)}>{dot && <i className="tab-dot" />}<Icon /><span>{String(label)}</span></button>;
      })}</nav>
    </main>
  );
}
