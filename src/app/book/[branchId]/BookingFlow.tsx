"use client";

import { useState, useEffect, useCallback, useMemo, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { ArrowLeft, ArrowRight, Check, Clock, AlertCircle, Star, Ban, LogOut, Sparkles,
         ChevronDown, ChevronUp, Droplets, Wind, Hand, Layers, Flower2, Plus, Ticket, X } from "lucide-react";
import { useLiff } from "@/hooks/useLiff";
import { onlineStartTimes } from "@/lib/slots";
import { branchHours } from "@/lib/branch-hours";
import TimeSlotPicker from "@/components/TimeSlotPicker";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Calendar } from "@/components/ui/calendar";
import { useLang } from "@/components/LanguageProvider";
import { HalloweenStrip } from "@/components/HalloweenDecor";
import TermsConsentBlock from "@/components/TermsConsentBlock";
import { BOOKING_TERMS_TH, BOOKING_TERMS_EN } from "@/lib/terms";
import { PROMO_CAMPAIGNS, getCurrentOrUpcomingPromotion, getPromotionServicePrice, getServicePromotion } from "@/lib/promotions";
import type { Branch, Service, BranchService, ServiceAddon } from "@/generated/prisma/client";
import { addonOfferedOn } from "@/lib/addon-availability";
import { COUPON_EXCLUDED_SKUS, quoteCoupon } from "@/lib/coupon-rules";

type BranchServiceWithService = BranchService & { service: Service };

interface Props {
  branch: Branch;
  branchServices: BranchServiceWithService[];
  addons: ServiceAddon[];
}

const LINE_SVG = (
  <svg width="14" height="14" viewBox="0 0 24 24" fill="white">
    <path d="M24 10.314C24 4.943 18.615.572 12 .572S0 4.943 0 10.314c0 4.811 4.27 8.842 10.035 9.608.391.082.923.258 1.058.59.12.301.079.766.038 1.08l-.164 1.02c-.045.301-.24 1.186 1.049.645 1.291-.539 6.916-4.078 9.436-6.975C23.176 14.393 24 12.458 24 10.314"/>
  </svg>
);

// Hair colour is a long service — restrict to a sensible window regardless of branch hours
const HAIR_COLOR_SLOTS = ["11:00","11:30","12:00","12:30","13:00","13:30","14:00","14:30","15:00","15:30","16:00"];

/** A code typed on the booking page (bookable coupon campaign) with its days left. */
interface CodeQuota {
  code: string; name: string; terms: string | null; valueLabel: string;
  discountType: string; discountValue: number; maxDiscountSatang: number | null; minSpendSatang: number;
  categories: string[]; serviceIds: string[];
  validFrom: string; validUntil: string; dailyLimit: number | null;
  days: { date: string; booked: number }[];
  /** The service it was checked against — another service drops the code. */
  forServiceId: string;
}

function ymdLocal(d: Date) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function formatPrice(satang: number) {
  return `฿${(satang / 100).toLocaleString()}`;
}

/** Effective member price for a service (null = no member discount configured). */
function computeMemberPrice(
  svc: { memberPrice: number | null; memberDiscountPercent: number },
  branchPrice: number,
): number | null {
  if (svc.memberPrice != null && svc.memberPrice > 0) return svc.memberPrice;
  if (svc.memberDiscountPercent) return Math.round(branchPrice * (1 - svc.memberDiscountPercent / 100));
  return null;
}

/** Whether a phone has member pricing (active membership or package) ON the
 *  appointment day — not merely today. `date` is "YYYY-MM-DD". */
async function fetchIsMember(phone: string, date: string): Promise<boolean> {
  const p = phone.trim();
  if (p.length < 8) return false;
  try {
    const r = await fetch(`/api/membership?phone=${encodeURIComponent(p)}&date=${date}`);
    if (!r.ok) return false;
    const data = await r.json();
    return data?.hasMemberPricing === true;
  } catch {
    return false;
  }
}

function addMinutes(time: string, minutes: number): string {
  const [h, m] = time.split(":").map(Number);
  const total = h * 60 + m + minutes;
  return `${String(Math.floor(total / 60) % 24).padStart(2, "0")}:${String(total % 60).padStart(2, "0")}`;
}

/**
 * Bookable categories, in customer-facing display order. This is an ALLOWLIST,
 * not just a sort: line ~254 filters the service list to these, which is what
 * keeps the sale-only SKUs (Membership, แพ็กเกจ — sold at the counter, not chair
 * time) out of the booking flow.
 *
 * Consequence to remember: a new service group created in the admin UI shows up
 * on the admin services page automatically (that page derives its headings from
 * distinct Service.category) but stays INVISIBLE to customers until it is added
 * here. Adding a group is therefore not yet a pure data change.
 */
export const CATEGORY_ORDER = ["บริการทั่วไป", "PJOLI Treatment", "Davines Spa", "Keratin Treatment", "ย้อมผม Milbon Ordeve", "ย้อมผม NIGAO"];

/** Pinned to the top of the menu (in this order), above the rest of their category. */
const FEATURED_FIRST = ["svc-rainy-detox-combo"];
const featuredRank = (id: string) => {
  const i = FEATURED_FIRST.indexOf(id);
  return i === -1 ? FEATURED_FIRST.length : i;
};

/** Services shown with a twinkling "New!" badge. Remove an id once it stops being new. */
const NEW_SERVICE_IDS = new Set<string>([]);

const CAT_EN: Record<string, string> = {
  "บริการทั่วไป":  "General Services",
  "Davines Spa":   "Davines Spa",
  "PJOLI Treatment": "PJOLI Treatment",
  "Keratin Treatment": "Keratin Treatment",
  "ย้อมผม Milbon Ordeve": "Hair Color · Milbon Ordeve",
  "ย้อมผม NIGAO": "NIGAO Color",
};

/**
 * Categories whose services are the same treatment priced by hair length. They
 * start collapsed: a wall of near-identical S/M/L/XL rows buries the handful of
 * genuinely different services above them.
 */
export const LENGTH_BASED_CATEGORIES = new Set(["Keratin Treatment", "ย้อมผม Milbon Ordeve", "ย้อมผม NIGAO"]);

/**
 * Add-ons carry no icon in the database, so match on their name and fall back
 * to a neutral one — a newly added add-on gets a sensible icon without needing
 * a schema change or an admin field.
 */
const ADDON_ICONS: { match: RegExp; Icon: typeof Droplets }[] = [
  { match: /แชมพู|shampoo/i,                 Icon: Droplets },
  { match: /หนีบ|ไดร์|straight|blow/i,        Icon: Wind },
  { match: /นวด|massage/i,                   Icon: Hand },
  { match: /ผมต่อ|extension/i,               Icon: Layers },
  { match: /สครับ|scrub|detox/i,             Icon: Sparkles },
  { match: /mask|ทรีทเม้นท์|treatment/i,      Icon: Flower2 },
];
function addonIcon(nameTh: string, name: string | null) {
  return ADDON_ICONS.find((a) => a.match.test(`${nameTh} ${name ?? ""}`))?.Icon ?? Plus;
}

const UI = {
  th: {
    steps: ["บริการ", "บริการเสริม", "วันเวลา", "ข้อมูล", "ยืนยัน"],
    lineStatus:    "เชื่อมต่อ LINE แล้ว",
    lineLogin:     "เข้าสู่ระบบ LINE",
    lineLogout:    "ออกจากระบบ",
    bookLabel: "จองคิว",
    chooseService: "เลือกบริการ", chooseServiceSub: "Choose a Service",
    chooseServiceHint: "เลือกบริการที่ต้องการ",
    catLengthHint: (n: number) => `แตะเพื่อเลือกความยาวผม · ${n} แบบ`,
    catViewHint:   (n: number) => `แตะเพื่อดูตัวเลือก · ${n} รายการ`,
    addons: "บริการเสริม", addonsSub: "Add-Ons",
    addonsHint: "เลือกบริการเสริมเพิ่มเติม (ไม่บังคับ)",
    noAddons: "ไม่ต้องการบริการเสริม",
    noAddonsSub: "No add-ons",
    addonsTotal: "เพิ่มบริการเสริม",
    chooseStaff: "เลือกช่างผม", chooseStaffSub: "Choose a Stylist",
    chooseStaffHint: "ไม่บังคับ — หรือให้เราเลือกช่างที่เหมาะสมให้คุณ",
    anyStaff: "ช่างที่ว่างในขณะนั้น",
    anyStaffSub: "ระบบจะจับคู่ช่างที่เหมาะสมที่สุดให้คุณ",
    dateTime: "เลือกวันและเวลา", dateTimeSub: "Date & Time",
    hairColorNotice: "ย้อมผมให้บริการเฉพาะ 11:00–16:00 น.",
    availableSlots: "เวลาที่ว่าง",
    slotTaken: "จอง",
    loadingSlots: "กำลังโหลด...",
    details: "ข้อมูลของคุณ", detailsSub: "Your Details",
    name: "ชื่อ-นามสกุล", namePh: "ชื่อของคุณ",
    phone: "เบอร์โทรศัพท์",
    email: "อีเมล", optional: "(ไม่บังคับ)",
    notes: "หมายเหตุถึงร้าน", notesPh: "แจ้งความต้องการพิเศษหรือข้อมูลเพิ่มเติม...",
    confirm: "ยืนยันการจอง", confirmSub: "Confirm Booking",
    branch: "สาขา", service: "บริการ", stylist: "ช่างผม",
    date: "วันที่", time: "เวลา", duration: "ระยะเวลา",
    minutes: "นาที", total: "ยอดรวม",
    submitBtn: "ยืนยันการจอง",
    submitting: "กำลังจอง...",
    termsTitle: "ข้อตกลงการจอง",
    termsLabel: "ฉันได้อ่านและยอมรับข้อตกลงการจอง",
    termsError: "กรุณายอมรับข้อตกลงการจองก่อนยืนยัน",
    back: "ย้อนกลับ", next: "ถัดไป", review: "ตรวจสอบการจอง",
    memberPrice: "ราคาสมาชิก",
    nigaoTitle: "ราคาบริการทำสีผมอาจมีการเปลี่ยนแปลง โดยช่างจะประเมินจากความยาวและสภาพเส้นผมจริงที่หน้าร้านก่อนให้บริการ",
    errorConflict: "เวลาที่เลือกถูกจองแล้ว กรุณาเลือกเวลาอื่น",
    errorGeneral: "เกิดข้อผิดพลาด กรุณาลองใหม่อีกครั้ง",
  },
  en: {
    steps: ["Service", "Add-Ons", "Date & Time", "Details", "Confirm"],
    lineStatus:    "Connected with LINE",
    lineLogin:     "Sign in with LINE",
    lineLogout:    "Sign out",
    bookLabel: "Book",
    chooseService: "Select a Service", chooseServiceSub: "เลือกบริการ",
    chooseServiceHint: "Choose the service you want",
    catLengthHint: (n: number) => `Tap to choose your hair length · ${n} options`,
    catViewHint:   (n: number) => `Tap to view options · ${n} services`,
    addons: "Add-Ons", addonsSub: "บริการเสริม",
    addonsHint: "Optional extras for your appointment",
    noAddons: "No add-ons",
    noAddonsSub: "ไม่ต้องการ",
    addonsTotal: "Add-ons",
    chooseStaff: "Choose a Stylist", chooseStaffSub: "เลือกช่างผม",
    chooseStaffHint: "Optional — or let us pick the best stylist for you",
    anyStaff: "Any Available Stylist",
    anyStaffSub: "We'll match you with the best available stylist",
    dateTime: "Date & Time", dateTimeSub: "เลือกวันและเวลา",
    hairColorNotice: "Hair color services available 11:00–16:00 only",
    availableSlots: "Available Times",
    slotTaken: "Booked",
    loadingSlots: "Loading...",
    details: "Your Details", detailsSub: "ข้อมูลของคุณ",
    name: "Full Name", namePh: "Your name",
    phone: "Phone Number",
    email: "Email", optional: "(optional)",
    notes: "Note to the salon", notesPh: "Any special requests or additional info...",
    confirm: "Confirm Booking", confirmSub: "ยืนยันการจอง",
    branch: "Branch", service: "Service", stylist: "Stylist",
    date: "Date", time: "Time", duration: "Duration",
    minutes: "min", total: "Total",
    submitBtn: "Confirm Booking",
    submitting: "Booking...",
    termsTitle: "Booking terms",
    termsLabel: "I have read and accept the booking terms",
    termsError: "Please accept the booking terms before confirming",
    back: "Back", next: "Next", review: "Review Booking",
    memberPrice: "Member price",
    nigaoTitle: "Hair color pricing may change — your stylist will assess your actual hair length and condition in-store before service.",
    errorConflict: "That time slot is already taken. Please choose another.",
    errorGeneral: "Something went wrong. Please try again.",
  },
};

export default function BookingFlow({ branch, branchServices, addons, modeSlot }: Props & {
  /** Who is coming (GroupFlow.tsx), shown above the service list. */
  modeSlot?: ReactNode;
}) {
  const router = useRouter();
  const { lang, toggle } = useLang();
  const u = UI[lang];
  const liff = useLiff();

  const STORAGE_KEY = `booking_state_${branch.id}`;

  const [step, setStep] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  // Deliberately not persisted to STORAGE_KEY — a restored draft should ask for
  // the terms again rather than resurrect a tick the customer may not remember.
  const [termsAccepted, setTermsAccepted] = useState(false);

  const [selectedService, setSelectedService] = useState<BranchServiceWithService | null>(null);
  const [selectedAddons, setSelectedAddons] = useState<Set<string>>(new Set());
  const [noAddons, setNoAddons] = useState(false);
  const [selectedDate, setSelectedDate] = useState<Date | undefined>(undefined);
  const [selectedTime, setSelectedTime] = useState("");
  const [takenSlots, setTakenSlots] = useState<string[]>([]);
  const [loadingSlots, setLoadingSlots] = useState(false);
  const [form, setForm] = useState<{ name: string; phone: string; email: string; notes: string; nickname: string }>(
    { name: "", phone: "", email: "", notes: "", nickname: "" }
  );
  const [lineName, setLineName] = useState("");

  // Booking-page codes: offers say which services take one (never the code itself).
  const [codeOffers, setCodeOffers] = useState<{ serviceIds: string[]; categories: string[] }[]>([]);
  const [code, setCode] = useState<CodeQuota | null>(null);
  const [codeInput, setCodeInput] = useState("");
  const [codeBusy, setCodeBusy] = useState(false);
  const [codeErr, setCodeErr] = useState("");
  useEffect(() => {
    let alive = true;
    fetch(`/api/coupons/offers?branchId=${encodeURIComponent(branch.id)}`)
      .then((r) => (r.ok ? r.json() : { offers: [] }))
      .then((d) => { if (alive) setCodeOffers(d.offers ?? []); })
      .catch(() => {});
    return () => { alive = false; };
  }, [branch.id]);

  // Restore booking state after Line LIFF login redirect (runs client-side only)
  useEffect(() => {
    try {
      const raw = sessionStorage.getItem(STORAGE_KEY);
      if (!raw) return;
      sessionStorage.removeItem(STORAGE_KEY);
      const s = JSON.parse(raw);
      if (s.step      !== undefined) setStep(s.step);
      if (s.serviceId) setSelectedService(branchServices.find(bs => bs.id === s.serviceId) ?? null);
      if (s.date)      setSelectedDate(new Date(s.date));
      if (s.time)      setSelectedTime(s.time);
      if (s.addonIds)  setSelectedAddons(new Set(s.addonIds));
      if (s.noAddons)  setNoAddons(s.noAddons);
      if (s.form)      setForm(s.form);
    } catch { /* ignore */ }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Store LINE display name separately; look up returning customer for pre-fill
  useEffect(() => {
    if (!liff.profile) return;

    // Store LINE name for reference — do NOT auto-fill the booking name field
    setLineName(liff.profile.displayName || "");
    setForm(f => ({
      ...f,
      email: f.email || liff.profile!.email || "",
    }));

    // Look up by LINE user ID — if they've booked before, pre-fill phone + nickname
    const uid = liff.profile.userId;
    if (!uid) return;
    fetch(`/api/customer/me?lineUserId=${encodeURIComponent(uid)}`)
      .then(r => r.json())
      .then((customer: { name: string; nickname: string | null; phone: string; email: string | null } | null) => {
        if (!customer) return;
        setForm(f => ({
          ...f,
          name:     f.name     || customer.name,
          nickname: f.nickname || customer.nickname || "",
          phone:    f.phone    || customer.phone,
          email:    f.email    || customer.email || "",
        }));
      })
      .catch(() => {});
  }, [liff.profile]);

  const todayKey = `${new Date().getFullYear()}-${String(new Date().getMonth() + 1).padStart(2, "0")}-${String(new Date().getDate()).padStart(2, "0")}`;
  // Campaign cards (lib/promotions.ts PROMO_CAMPAIGNS) for promotions running or
  // coming up, one per service this branch offers. While a campaign is shown its
  // card is the single place to select that service: keeping the catalogue row
  // as well makes it look like two separate services, which is confusing on a phone.
  const campaigns = PROMO_CAMPAIGNS.flatMap((card) => {
    if (todayKey > card.promotion.endsOn) return [];
    const bs = branchServices.find((s) => s.serviceId === card.promotion.serviceId);
    return bs ? [{ card, bs }] : [];
  });
  const campaignServiceIds = new Set(campaigns.map(({ bs }) => bs.serviceId));
  const visibleBranchServices = campaigns.length
    ? branchServices.filter((bs) => !campaignServiceIds.has(bs.serviceId))
    : branchServices;
  const categories = CATEGORY_ORDER.filter((c) => visibleBranchServices.some((bs) => bs.service.category === c));

  // Collapsible categories. Length-priced ones (keratin, colour) start closed so
  // their S/M/L/XL variants don't bury the shorter service list above them.
  const [openCats, setOpenCats] = useState<Set<string>>(
    () => new Set(CATEGORY_ORDER.filter((c) => !LENGTH_BASED_CATEGORIES.has(c))),
  );
  const toggleCat = useCallback((cat: string) => {
    setOpenCats(prev => {
      const next = new Set(prev);
      next.has(cat) ? next.delete(cat) : next.add(cat);
      return next;
    });
  }, []);
  const chooseCampaign = (bs: BranchServiceWithService) => {
    setSelectedService(bs);
    setOpenCats((prev) => new Set(prev).add(bs.service.category));
  };
  const isHairColor = selectedService?.service.advanceBookingRequired ?? false;

  // Build the slot list for the selected day.
  // Sunday (0) opens at 10:00; Mon–Sat open at branch.openTime (default 08:00).
  // branch-bangna is open 07:00–21:00 every day, Sunday included — no 10:00 floor there.
  // Last online start is 45 min before branch.closeTime (21:00 close → 20:15),
  // the same list the server checks (lib/slots.ts).
  const timeSlots = useMemo(() => {
    if (isHairColor) return HAIR_COLOR_SLOTS;
    // Per-branch day-of-week hours (lib/branch-hours.ts), same as the server.
    const { open, close } = branchHours(
      { id: branch.id, openTime: branch.openTime, closeTime: branch.closeTime },
      selectedDate ? selectedDate.getDay() : 1,
    );
    return onlineStartTimes(open, close);
  }, [isHairColor, selectedDate, branch.id, branch.openTime, branch.closeTime]);

  // Fetch availability when date, staff, or service changes
  useEffect(() => {
    if (!selectedDate || !selectedService) return;
    setLoadingSlots(true);
    setTakenSlots([]);
    const localDate = `${selectedDate.getFullYear()}-${String(selectedDate.getMonth()+1).padStart(2,"0")}-${String(selectedDate.getDate()).padStart(2,"0")}`;
    const params = new URLSearchParams({
      branchId: branch.id,
      date: localDate,
      duration: String(selectedService.duration),
    });
    fetch(`/api/availability?${params}`)
      .then((r) => r.json())
      .then((data) => setTakenSlots(data.taken ?? []))
      .catch(() => {})
      .finally(() => setLoadingSlots(false));
  }, [selectedDate, selectedService?.duration, branch.id]);

  const toggleAddon = (id: string) => {
    setNoAddons(false);
    setSelectedAddons((prev) => {
      const next = new Set(prev);
      next.has(id) ? next.delete(id) : next.add(id);
      return next;
    });
  };

  const handleNoAddons = () => {
    setNoAddons(true);
    setSelectedAddons(new Set());
  };

  const selectedAddonItems = addons.filter((a) => selectedAddons.has(a.id));
  // Latest bookable day imposed by the chosen add-ons' end dates ("YYYY-MM-DD"),
  // judged on the appointment date. null = no limit.
  const addonLastDay = selectedAddonItems.reduce<string | null>(
    (min, a) => (a.availableUntil && (!min || a.availableUntil < min) ? a.availableUntil : min),
    // A time-limited service (Service.endsOn) caps the date the same way.
    selectedService?.service.endsOn ?? null);
  const addonsTotal = selectedAddonItems.reduce((sum, a) => sum + a.price, 0);

  // Membership / package / voucher purchases never take a coupon (COUPON_EXCLUDED_SKUS).
  const codeOffered = !!selectedService && !COUPON_EXCLUDED_SKUS.has(selectedService.serviceId) && codeOffers.some((o) => o.serviceIds.length > 0
    ? o.serviceIds.includes(selectedService.serviceId)
    : o.categories.length === 0 || o.categories.includes(selectedService.service.category));
  const activeCode = code && selectedService && code.forServiceId === selectedService.serviceId ? code : null;
  /** The code's day still has a slot (always true without a code). */
  const codeDayOk = (d: Date) => {
    if (!activeCode) return true;
    const day = activeCode.days.find((x) => x.date === ymdLocal(d));
    return !!day && (activeCode.dailyLimit == null || day.booked < activeCode.dailyLimit);
  };
  const codeOff = activeCode && selectedService
    ? quoteCoupon(activeCode, [{ serviceId: selectedService.serviceId, category: selectedService.service.category, amountSatang: selectedService.price }]).discountSatang
    : 0;
  const codeValue = activeCode && selectedService
    ? (codeOff >= selectedService.price ? (lang === "th" ? "ฟรี" : "Free") : (lang === "th" ? `ลด ${formatPrice(codeOff)}` : `${formatPrice(codeOff)} off`))
    : "";
  const loadCode = async (typed: string) => {
    if (!selectedService || !typed.trim()) return;
    setCodeBusy(true);
    setCodeErr("");
    try {
      const q = new URLSearchParams({ code: typed.trim(), branchId: branch.id, serviceId: selectedService.serviceId });
      const r = await fetch(`/api/coupons/quota?${q}`, { cache: "no-store" });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) {
        setCode(null);
        setCodeErr(d.error ?? (lang === "th" ? "ใช้โค้ดนี้ไม่ได้" : "This code can't be used"));
        return;
      }
      setCode({ ...d, forServiceId: selectedService.serviceId });
      setCodeInput("");
    } catch {
      setCodeErr(lang === "th" ? "เชื่อมต่อไม่สำเร็จ ลองใหม่อีกครั้ง" : "Connection failed — please try again");
    } finally {
      setCodeBusy(false);
    }
  };

  const canProceed = () => {
    if (step === 0) return !!selectedService;
    if (step === 2) return !!selectedDate && !!selectedTime && codeDayOk(selectedDate);
    if (step === 3) return form.name.trim() !== "" && form.phone.trim() !== "";
    return true;
  };

  const handleSubmit = async () => {
    if (!selectedService || !selectedDate || !selectedTime) return;
    if (!termsAccepted) { setError(u.termsError); return; }
    setLoading(true);
    setError("");

    try {
      // Resolve member pricing authoritatively before storing. A member must be
      // charged the member price from the start — otherwise the booking is saved at
      // full price and the LINE group notification (which fires on create and reads
      // the stored totalPrice) reports the wrong amount. Checked at submit so it's
      // race-free regardless of when the phone was entered.
      const memberPrice = computeMemberPrice(selectedService.service, selectedService.price);
      const appointmentYmd = `${selectedDate.getFullYear()}-${String(selectedDate.getMonth()+1).padStart(2,"0")}-${String(selectedDate.getDate()).padStart(2,"0")}`;
      const isMember = await fetchIsMember(form.phone, appointmentYmd);
      const promotionalPrice = getPromotionServicePrice(
        selectedService.serviceId,
        selectedDate,
        isMember,
      );
      const servicePrice = promotionalPrice ?? (
        memberPrice != null && memberPrice < selectedService.price && isMember
          ? memberPrice
          : selectedService.price
      );
      const totalPrice = servicePrice + addonsTotal;

      const res = await fetch("/api/bookings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          branchId: branch.id,
          serviceId: selectedService.serviceId,
          staffId: null,
          date: `${selectedDate.getFullYear()}-${String(selectedDate.getMonth()+1).padStart(2,"0")}-${String(selectedDate.getDate()).padStart(2,"0")}`,
          startTime: selectedTime,
          endTime: addMinutes(selectedTime, selectedService.duration),
          totalPrice,
          addonIds: [...selectedAddons],
          name: form.name,
          nickname: form.nickname || null,
          phone: form.phone,
          email: form.email || null,
          notes: form.notes || null,
          lineUserId:       liff.profile?.userId      || null,
          linePictureUrl:   liff.profile?.pictureUrl  || null,
          lineDisplayName:  lineName || null,
          termsAccepted:    true,
          ...(activeCode ? { couponCode: activeCode.code } : {}),
        }),
      });

      if (res.status === 409) {
        // A code problem (day just filled up, already used…) says so itself.
        const d = await res.json().catch(() => ({}));
        setError(d.coupon && d.error ? d.error : u.errorConflict);
        if (d.coupon && activeCode) void loadCode(activeCode.code);
        setLoading(false);
        return;
      }
      if (!res.ok) throw new Error();
      const booking = await res.json();
      router.push(`/confirm/${booking.id}`);
    } catch {
      setError(u.errorGeneral);
      setLoading(false);
    }
  };

  const LIFF_URL = `https://liff.line.me/${process.env.NEXT_PUBLIC_LIFF_ID ?? ""}`;

  const handleLineLogin = () => {
    const isMobile = typeof navigator !== "undefined"
      && /Mobi|Android|iPhone|iPad|iPod/i.test(navigator.userAgent);
    if (isMobile) {
      window.location.href = LIFF_URL;
    } else {
      liff.login();
    }
  };

  const handleLineLogout = () => {
    liff.logout();
    // Send user back to /book so the login prompt there can re-appear
    router.replace("/book");
  };

  return (
    <div className="min-h-screen" style={{ backgroundColor: "#FFFAF7" }}>
      {/* Top bar */}
      <div className="bg-white border-b px-6 py-4" style={{ borderColor: "#D8B4A3" }}>
        <div className="max-w-2xl mx-auto flex items-center gap-3">
          <Link href="/?tab=book" replace className="transition-colors" style={{ color: "#6F574D" }}>
            <ArrowLeft className="w-5 h-5" />
          </Link>
          <div className="flex-1">
            <p className="text-xs uppercase tracking-widest" style={{ color: "#D8B4A3" }}>{u.bookLabel}</p>
            <h1 className="text-base font-medium" style={{ color: "#45352F" }}>{branch.name}</h1>
          </div>
          {/* Language toggle */}
          <button
            onClick={toggle}
            className="text-xs font-medium px-3 py-1 rounded-full border-2 transition-colors"
            style={{ borderColor: "#D8B4A3", color: "#6F574D" }}
          >
            {lang === "th" ? "EN" : "TH"}
          </button>
        </div>
      </div>

      {/* Persistent LINE status bar */}
      {liff.ready && (
        <div className="border-b" style={{
          background:  liff.isLoggedIn ? "#F0FFF4" : "#FFFBF8",
          borderColor: liff.isLoggedIn ? "#BBF7D0" : "#F1E4DC",
        }}>
          <div className="max-w-2xl mx-auto px-6 py-2 flex items-center gap-3">
            {liff.isLoggedIn && liff.profile ? (
              <>
                {liff.profile.pictureUrl && (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={liff.profile.pictureUrl} alt="" className="w-7 h-7 rounded-full flex-shrink-0" />
                )}
                <div className="flex-1 min-w-0">
                  <p className="text-xs font-medium truncate" style={{ color: "#166534" }}>
                    {liff.profile.displayName}
                  </p>
                  <p className="text-[10px] leading-tight" style={{ color: "#15803D" }}>
                    {u.lineStatus} ✓
                  </p>
                </div>
                {!liff.isInClient && (
                  <button
                    onClick={handleLineLogout}
                    className="flex items-center gap-1 text-xs px-3 py-1.5 rounded-full transition-colors hover:bg-white"
                    style={{ color: "#166534", border: "1px solid #BBF7D0" }}
                  >
                    <LogOut className="w-3 h-3" />
                    {u.lineLogout}
                  </button>
                )}
              </>
            ) : (
              <>
                <div className="w-7 h-7 rounded-full flex items-center justify-center flex-shrink-0" style={{ background: "#06C755" }}>
                  {LINE_SVG}
                </div>
                <p className="flex-1 text-xs" style={{ color: "#6F574D" }}>
                  {lang === "th" ? "ยังไม่ได้เข้าสู่ระบบ LINE" : "Not signed in with LINE"}
                </p>
                <button
                  onClick={handleLineLogin}
                  className="text-xs font-medium px-3 py-1.5 rounded-full text-white transition-opacity hover:opacity-90"
                  style={{ background: "#06C755" }}
                >
                  {u.lineLogin}
                </button>
              </>
            )}
          </div>
        </div>
      )}

      <HalloweenStrip />

      {/* Step indicator */}
      <div className="bg-white border-b" style={{ borderColor: "#F1E4DC" }}>
        <div className="max-w-2xl mx-auto px-6 py-3 flex gap-1">
          {u.steps.map((label, i) => (
            <div key={label} className="flex items-center gap-1 flex-1 min-w-0">
              <div
                className="w-5 h-5 rounded-full flex-shrink-0 flex items-center justify-center text-xs font-medium"
                style={
                  i < step
                    ? { backgroundColor: "#B52F3A", color: "white" }
                    : i === step
                    ? { backgroundColor: "#B52F3A", color: "white", outline: "2px solid #D8B4A3", outlineOffset: "2px" }
                    : { backgroundColor: "#F1E4DC", color: "#977A6F" }
                }
              >
                {i < step ? <Check className="w-3 h-3" /> : i + 1}
              </div>
              <span
                className="text-xs truncate hidden sm:block"
                style={{ color: i === step ? "#45352F" : "#977A6F", fontWeight: i === step ? 500 : 400 }}
              >
                {label}
              </span>
              {i < u.steps.length - 1 && <div className="flex-1 h-px mx-1" style={{ backgroundColor: "#EADDD4" }} />}
            </div>
          ))}
        </div>
      </div>

      <div className="max-w-2xl mx-auto px-6 py-8">

        {/* ── Step 0: Service selection ── */}
        {step === 0 && (
          <div>
            {modeSlot}
            <h2 className="text-xl font-medium mb-1" style={{ color: "#45352F" }}>
              {u.chooseService} <span className="text-base font-light" style={{ color: "#977A6F" }}>/ {u.chooseServiceSub}</span>
            </h2>
            <p className="text-sm mb-6" style={{ color: "#977A6F" }}>{u.chooseServiceHint}</p>

            {campaigns.map(({ card, bs }) => {
              const th = lang === "th";
              const picked = selectedService?.id === bs.id;
              const promo = card.promotion;
              const listMember = computeMemberPrice(bs.service, bs.price);
              const sub = th ? card.subTh : card.subEn;
              return (
                <section
                  key={bs.id}
                  className="relative overflow-hidden rounded-2xl p-5 mb-5 text-white shadow-lg border-2"
                  style={{
                    background: "linear-gradient(135deg, #70151C 0%, #B4232A 52%, #E15345 100%)",
                    borderColor: picked ? "#FFD66B" : "transparent",
                  }}
                >
                  <div className="absolute -right-8 -top-12 w-44 h-44 rounded-full opacity-20 border-[28px] border-white" />
                  <div className="relative">
                    <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold tracking-wide" style={{ backgroundColor: "rgba(255,255,255,0.18)" }}>
                      <Sparkles className="w-3.5 h-3.5" /> {th ? card.badgeTh : card.badgeEn}
                    </div>
                    <p className="mt-3 text-xl font-semibold leading-tight whitespace-pre-line">{th ? card.titleTh : card.titleEn}</p>
                    {sub && <p className="mt-1 text-sm" style={{ color: "#FFE4DB" }}>{sub}</p>}

                    <div className="flex items-end gap-5 mt-5">
                      <div>
                        <p className="text-xs" style={{ color: "#FFE4DB" }}>
                          {th ? "ลูกค้าทั่วไป" : "Regular"} <span className="line-through opacity-75">{formatPrice(bs.price)}</span>
                        </p>
                        <p className="text-4xl font-bold leading-none">{formatPrice(promo.regularPrice)}</p>
                      </div>
                      <div className="pb-0.5 border-l pl-5" style={{ borderColor: "rgba(255,255,255,0.35)" }}>
                        <p className="text-xs" style={{ color: "#FFE4DB" }}>
                          {th ? "พิเศษสำหรับสมาชิก" : "Members"}{" "}
                          {listMember != null && listMember > promo.memberPrice && (
                            <span className="line-through opacity-75">{formatPrice(listMember)}</span>
                          )}
                        </p>
                        <p className="text-2xl font-bold leading-none">{formatPrice(promo.memberPrice)}</p>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => chooseCampaign(bs)}
                      className="mt-5 w-full rounded-xl py-3 text-sm font-semibold transition-transform active:scale-[0.98]"
                      style={picked
                        ? { backgroundColor: "#FFE08A", color: "#5A1519" }
                        : { backgroundColor: "white", color: "#B52F3A" }}
                    >
                      {picked
                        ? (th ? "✓ เลือกโปรโมชั่นนี้แล้ว" : "✓ Promotion selected")
                        : (th ? "เลือกโปรโมชั่นนี้" : "Choose this promotion")}
                    </button>
                    <p className="mt-2 text-center text-[11px]" style={{ color: "#FFE4DB" }}>
                      {th ? card.noteTh : card.noteEn}
                    </p>
                  </div>
                </section>
              );
            })}

            {categories.map((cat) => {
              const isOpen = openCats.has(cat);
              const catLabel = lang === "th" ? cat : (CAT_EN[cat] ?? cat);
              const catServices = visibleBranchServices.filter((bs) => bs.service.category === cat);
              const selectedInCat = catServices.find((bs) => selectedService?.id === bs.id);
              const closedHint = selectedInCat
                ? (lang === "th"
                    ? selectedInCat.service.nameTh
                    : (selectedInCat.service.name || selectedInCat.service.nameTh))
                : LENGTH_BASED_CATEGORIES.has(cat)
                  ? u.catLengthHint(catServices.length)
                  : u.catViewHint(catServices.length);
              return (
                <div key={cat} className="mb-4">
                  {isOpen ? (
                    /* Open: a quiet divider — the list underneath speaks for itself. */
                    <button
                      type="button"
                      onClick={() => toggleCat(cat)}
                      className="w-full flex items-center gap-2 mb-2 py-1"
                    >
                      <div className="h-px flex-1" style={{ backgroundColor: "#D8B4A3" }} />
                      <p className="text-xs font-semibold uppercase tracking-widest px-2" style={{ color: "#B52F3A" }}>
                        {catLabel}
                      </p>
                      <div className="h-px flex-1" style={{ backgroundColor: "#D8B4A3" }} />
                      <ChevronUp className="w-4 h-4 flex-shrink-0 ml-1" style={{ color: "#977A6F" }} />
                    </button>
                  ) : (
                    /* Closed: has to look like something you press. As a hairline
                       divider it read as a heading, and the length options behind
                       it went unfound. */
                    <button
                      type="button"
                      onClick={() => toggleCat(cat)}
                      className="w-full flex items-center justify-between gap-3 mb-2 p-4 rounded-xl border-2 transition-all text-left"
                      style={selectedInCat
                        ? { borderColor: "#B52F3A", backgroundColor: "#FFF3ED" }
                        : { borderColor: "#D8B4A3", backgroundColor: "white" }}
                    >
                      <div className="min-w-0">
                        <p className="text-xs font-semibold uppercase tracking-widest" style={{ color: "#B52F3A" }}>
                          {catLabel}
                        </p>
                        <p className="text-xs mt-1 truncate" style={{ color: selectedInCat ? "#45352F" : "#977A6F" }}>
                          {selectedInCat && <Check className="w-3 h-3 inline-block mr-1" style={{ color: "#B52F3A" }} />}
                          {closedHint}
                        </p>
                      </div>
                      <ChevronDown className="w-5 h-5 flex-shrink-0" style={{ color: "#B52F3A" }} />
                    </button>
                  )}

                  {isOpen && (
                    <>
                      {cat.startsWith("ย้อมผม") && (
                        <div className="flex items-start gap-2 p-3 rounded-lg mb-3 text-sm" style={{ backgroundColor: "#FFF3ED", borderLeft: "3px solid #B52F3A" }}>
                          <AlertCircle className="w-4 h-4 flex-shrink-0 mt-0.5" style={{ color: "#B52F3A" }} />
                          <div style={{ color: "#5C4A42" }}>
                            <p className="text-xs">{u.nigaoTitle}</p>
                          </div>
                        </div>
                      )}

                      <div className="grid gap-3 mb-4">
                        {visibleBranchServices
                          .filter((bs) => bs.service.category === cat)
                          .sort((a, b) => featuredRank(a.serviceId) - featuredRank(b.serviceId) || (LENGTH_BASED_CATEGORIES.has(cat) ? a.price - b.price : 0))
                          .map((bs) => {
                            const isSelected = selectedService?.id === bs.id;
                            const svcName = lang === "th" ? bs.service.nameTh : (bs.service.name || bs.service.nameTh);
                            const svcDesc = lang === "th"
                              ? bs.service.descriptionTh
                              : (bs.service.description || bs.service.descriptionTh);
                            return (
                              <button
                                key={bs.id}
                                onClick={() => setSelectedService(bs)}
                                className="relative w-full text-left p-4 rounded-xl border-2 transition-all"
                                style={isSelected
                                  ? { borderColor: "#B52F3A", backgroundColor: "#B52F3A", color: "white" }
                                  : { borderColor: "#EADDD4", backgroundColor: "white", color: "#45352F" }}
                              >
                                <div className="flex items-start justify-between gap-2">
                                  <div className="flex-1">
                                    <p className="font-medium flex flex-wrap items-center gap-x-2 gap-y-1">
                                      {svcName}
                                      {NEW_SERVICE_IDS.has(bs.serviceId) && (
                                        <span className="new-badge">
                                          <Star className="new-star" aria-hidden="true" />
                                          New!
                                          <Star className="new-star" aria-hidden="true" />
                                        </span>
                                      )}
                                      {/* Time-limited menu item (Service.endsOn) */}
                                      {bs.service.endsOn && (
                                        <span className="new-badge">
                                          <Star className="new-star" aria-hidden="true" />
                                          Promotion
                                          <Star className="new-star" aria-hidden="true" />
                                        </span>
                                      )}
                                    </p>
                                    {svcDesc && (
                                      <p className="text-sm mt-1" style={{ color: isSelected ? "rgba(255,255,255,0.75)" : "#977A6F" }}>
                                        {svcDesc}
                                      </p>
                                    )}
                                    {bs.service.endsOn && (
                                      <p className="text-xs mt-1 font-medium" style={{ color: isSelected ? "#FFE08A" : "#B52F3A" }}>
                                        {lang === "th" ? "หมดอายุวันที่ " : "Expires "}
                                        {new Date(bs.service.endsOn + "T12:00:00").toLocaleDateString(
                                          lang === "th" ? "th-TH" : "en-GB",
                                          { day: "numeric", month: "long", year: "numeric" },
                                        )}
                                      </p>
                                    )}
                                    {/*
                                      Via computeMemberPrice, not service.memberPrice directly: a
                                      service can express its member rate as a percentage instead of
                                      a fixed price, and reading the raw field silently hid the badge
                                      for those (the discount still applied at confirm — see the
                                      computeMemberPrice call in the submit path — so it was
                                      under-advertised rather than mischarged).
                                    */}
                                    {(() => {
                                      const promo = getCurrentOrUpcomingPromotion(bs.serviceId, todayKey);
                                      const memberPrice = promo ? promo.memberPrice : computeMemberPrice(bs.service, bs.price);
                                      if (memberPrice == null || memberPrice >= bs.price) return null;
                                      return (
                                        <p className="text-xs mt-1 flex items-center gap-1" style={{ color: isSelected ? "rgba(255,255,255,0.7)" : "#B52F3A" }}>
                                          <Star className="w-3 h-3" />
                                          {u.memberPrice} {formatPrice(memberPrice)}
                                        </p>
                                      );
                                    })()}
                                    {(() => {
                                      const promo = getCurrentOrUpcomingPromotion(bs.serviceId, todayKey);
                                      if (!promo) return null;
                                      return (
                                        <p className="text-xs mt-1 font-medium" style={{ color: isSelected ? "#FFE08A" : "#B52F3A" }}>
                                          {lang === "th" ? promo.labelTh : promo.labelEn}
                                        </p>
                                      );
                                    })()}
                                  </div>
                                  <div className="flex-shrink-0 text-right">
                                    {getCurrentOrUpcomingPromotion(bs.serviceId, todayKey) ? (
                                      <>
                                        <p className="text-xs line-through" style={{ color: isSelected ? "rgba(255,255,255,0.65)" : "#977A6F" }}>{formatPrice(bs.price)}</p>
                                        <p className="font-semibold text-lg">{formatPrice(getCurrentOrUpcomingPromotion(bs.serviceId, todayKey)!.regularPrice)}</p>
                                      </>
                                    ) : (
                                      <p className="font-semibold text-lg">{formatPrice(bs.price)}</p>
                                    )}
                                    <p className="text-xs flex items-center gap-1 justify-end mt-0.5" style={{ color: isSelected ? "rgba(255,255,255,0.6)" : "#977A6F" }}>
                                      <Clock className="w-3 h-3" /> {bs.duration} {u.minutes}
                                    </p>
                                  </div>
                                </div>
                              </button>
                            );
                          })}
                      </div>
                    </>
                  )}
                </div>
              );
            })}
          </div>
        )}

        {/* ── Step 1: Add-ons ── */}
        {step === 1 && (
          <div>
            <h2 className="text-xl font-medium mb-1" style={{ color: "#45352F" }}>
              {u.addons} <span className="text-base font-light" style={{ color: "#977A6F" }}>/ {u.addonsSub}</span>
            </h2>
            <p className="text-sm mb-6" style={{ color: "#977A6F" }}>{u.addonsHint}</p>
            <div className="grid gap-3">
              {/* None option */}
              <button
                onClick={handleNoAddons}
                className="w-full text-left p-4 rounded-xl border-2 transition-all flex items-center gap-3"
                style={noAddons
                  ? { borderColor: "#B52F3A", backgroundColor: "#B52F3A", color: "white" }
                  : { borderColor: "#EADDD4", backgroundColor: "white" }}
              >
                <Ban className="w-4 h-4 flex-shrink-0" style={{ color: noAddons ? "white" : "#977A6F" }} />
                <div>
                  <p className="font-medium" style={{ color: noAddons ? "white" : "#45352F" }}>{u.noAddons}</p>
                  <p className="text-xs" style={{ color: noAddons ? "rgba(255,255,255,0.7)" : "#977A6F" }}>{u.noAddonsSub}</p>
                </div>
              </button>

              {addons.map((a) => {
                const isChecked = selectedAddons.has(a.id);
                const AddonIcon = addonIcon(a.nameTh, a.name);
                return (
                  <button
                    key={a.id}
                    onClick={() => toggleAddon(a.id)}
                    className="w-full text-left p-4 rounded-xl border-2 transition-all flex items-center justify-between"
                    style={isChecked
                      ? { borderColor: "#B52F3A", backgroundColor: "#FFF3ED" }
                      : { borderColor: "#EADDD4", backgroundColor: "white" }}
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div
                        className="w-5 h-5 rounded flex items-center justify-center flex-shrink-0 border-2"
                        style={isChecked
                          ? { backgroundColor: "#B52F3A", borderColor: "#B52F3A" }
                          : { borderColor: "#D8B4A3" }}
                      >
                        {isChecked && <Check className="w-3 h-3 text-white" />}
                      </div>
                      <AddonIcon className="w-4 h-4 flex-shrink-0" style={{ color: isChecked ? "#B52F3A" : "#977A6F" }} />
                      <p className="font-medium" style={{ color: "#45352F" }}>
                        {lang === "th" ? a.nameTh : (a.name || a.nameTh)}
                      </p>
                    </div>
                    <div className="text-right flex-shrink-0 ml-2">
                      <p className="font-semibold whitespace-nowrap" style={{ color: "#B52F3A" }}>+{formatPrice(a.price)}</p>
                      {a.availableUntil && (
                        <p className="text-[11px] whitespace-nowrap" style={{ color: "#977A6F" }}>
                          {lang === "th" ? "นัดหมายถึง " : "Appointments until "}
                          {new Date(a.availableUntil + "T12:00:00").toLocaleDateString(lang === "th" ? "th-TH" : "en-GB", { day: "numeric", month: "short", year: "numeric" })}
                        </p>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
            {selectedAddons.size > 0 && (
              <div className="mt-4 p-3 rounded-lg text-sm" style={{ backgroundColor: "#FFF3ED" }}>
                <p style={{ color: "#5C4A42" }}>{u.addonsTotal}: <span className="font-semibold">+{formatPrice(addonsTotal)}</span></p>
              </div>
            )}
          </div>
        )}

        {/* ── Step 2: Date & Time ── */}
        {step === 2 && (
          <div>
            <h2 className="text-xl font-medium mb-1" style={{ color: "#45352F" }}>
              {u.dateTime} <span className="text-base font-light" style={{ color: "#977A6F" }}>/ {u.dateTimeSub}</span>
            </h2>

            {/* Opening hours hint */}
            <p className="text-xs mb-3 flex items-center gap-1.5" style={{ color: "#977A6F" }}>
              <Clock className="w-3.5 h-3.5 flex-shrink-0" />
              {lang === "th"
                ? "จ–ส 08:00–21:00 · อา 10:00–21:00 (รับจองทุก 15 นาที ถึง 20:15)"
                : "Mon–Sat 08:00–21:00 · Sun 10:00–21:00 (every 15 min, last 20:15)"}
            </p>

            {isHairColor && (
              <p className="text-sm mb-4 flex items-center gap-1" style={{ color: "#B52F3A" }}>
                <AlertCircle className="w-4 h-4" /> {u.hairColorNotice}
              </p>
            )}
            {codeOffered && (
              <div className="bg-white rounded-xl border p-4 mb-4" style={{ borderColor: activeCode ? "#B52F3A" : "#EADDD4" }}>
                {activeCode ? (
                  <>
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-sm font-medium flex items-center gap-1.5" style={{ color: "#45352F" }}>
                          <Ticket className="w-4 h-4 flex-shrink-0" style={{ color: "#B52F3A" }} />
                          {activeCode.code} · {activeCode.name}
                        </p>
                        <p className="text-xs mt-0.5" style={{ color: "#B52F3A" }}>
                          {codeValue} {lang === "th" ? "เมื่อจองด้วยโค้ดนี้" : "with this code"}
                        </p>
                      </div>
                      <button type="button" onClick={() => { setCode(null); setCodeErr(""); }} className="p-1 -m-1" style={{ color: "#977A6F" }}
                        aria-label={lang === "th" ? "ไม่ใช้โค้ด" : "Remove code"}>
                        <X className="w-4 h-4" />
                      </button>
                    </div>
                    <p className="text-xs mt-3 mb-1.5" style={{ color: "#6F574D" }}>
                      {activeCode.dailyLimit != null
                        ? (lang === "th"
                            ? `สิทธิ์ที่เหลือ (วันละ ${activeCode.dailyLimit} คิว · ใครจองก่อนได้ก่อน) — แตะเพื่อเลือกวัน`
                            : `Places left (${activeCode.dailyLimit} a day · first come, first served) — tap a day`)
                        : (lang === "th" ? "ช่วงวันที่ใช้โค้ดได้" : "When this code works")}
                    </p>
                    {activeCode.days.length === 0 ? (
                      <p className="text-xs" style={{ color: "#B52F3A" }}>{lang === "th" ? "หมดช่วงใช้โค้ดแล้ว" : "This code has ended"}</p>
                    ) : activeCode.dailyLimit == null ? (
                      // No daily limit: every day in the window works — the calendar below
                      // already greys out days outside it, so no day-by-day list.
                      <p className="text-xs" style={{ color: "#45352F" }}>
                        {lang === "th"
                          ? `ใช้ได้ทุกวัน ${new Date(activeCode.days[0].date + "T12:00:00").toLocaleDateString("th-TH", { day: "numeric", month: "short" })} – ${new Date(activeCode.days[activeCode.days.length - 1].date + "T12:00:00").toLocaleDateString("th-TH", { day: "numeric", month: "short", year: "numeric" })} — เลือกวันจากปฏิทินด้านล่าง`
                          : `Works every day ${new Date(activeCode.days[0].date + "T12:00:00").toLocaleDateString("en-GB", { day: "numeric", month: "short" })} – ${new Date(activeCode.days[activeCode.days.length - 1].date + "T12:00:00").toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })} — pick a day below`}
                      </p>
                    ) : (
                      <div className="flex flex-wrap gap-1.5">
                        {activeCode.days.map((d) => {
                          const left = activeCode.dailyLimit == null ? null : Math.max(0, activeCode.dailyLimit - d.booked);
                          const full = left === 0;
                          const picked = !!selectedDate && ymdLocal(selectedDate) === d.date;
                          return (
                            <button key={d.date} type="button" disabled={full}
                              onClick={() => { setSelectedDate(new Date(d.date + "T12:00:00")); setSelectedTime(""); }}
                              className="px-2.5 py-1.5 rounded-lg text-xs text-center min-w-[64px] disabled:cursor-not-allowed"
                              style={picked
                                ? { background: "#B52F3A", color: "white", border: "1px solid #B52F3A" }
                                : full
                                  ? { background: "#F5F0EC", color: "#B8A69C", border: "1px solid #EADDD4" }
                                  : { background: "white", color: "#45352F", border: "1px solid #D8B4A3" }}>
                              <span className="block font-medium">
                                {new Date(d.date + "T12:00:00").toLocaleDateString(lang === "th" ? "th-TH" : "en-GB", { day: "numeric", month: "short" })}
                              </span>
                              <span className="block">
                                {full ? (lang === "th" ? "เต็ม" : "Full") : left == null ? (lang === "th" ? "ว่าง" : "Open") : (lang === "th" ? `เหลือ ${left}` : `${left} left`)}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    )}
                    {selectedDate && !codeDayOk(selectedDate) && (
                      <p className="text-xs mt-2" style={{ color: "#B52F3A" }}>
                        {lang === "th"
                          ? "วันที่เลือกใช้โค้ดนี้ไม่ได้ (เต็มหรืออยู่นอกช่วง) — เลือกวันที่ยังมีสิทธิ์ หรือกด ✕ เพื่อจองแบบไม่ใช้โค้ด"
                          : "This code can't be used on the chosen day (full or outside its dates) — pick a day with places, or tap ✕ to book without it"}
                      </p>
                    )}
                    {activeCode.terms && <p className="text-[11px] mt-2 whitespace-pre-line" style={{ color: "#977A6F" }}>{activeCode.terms}</p>}
                  </>
                ) : (
                  <>
                    <p className="text-sm font-medium mb-2 flex items-center gap-1.5" style={{ color: "#45352F" }}>
                      <Ticket className="w-4 h-4" style={{ color: "#B52F3A" }} />
                      {lang === "th" ? "มีโค้ดสิทธิ์พิเศษ?" : "Have a code?"}
                    </p>
                    <div className="flex gap-2">
                      <Input value={codeInput} onChange={(e) => setCodeInput(e.target.value.toUpperCase())}
                        onKeyDown={(e) => { if (e.key === "Enter") void loadCode(codeInput); }}
                        placeholder={lang === "th" ? "กรอกโค้ด" : "Enter code"} className="uppercase" autoCapitalize="characters" />
                      <button type="button" onClick={() => void loadCode(codeInput)} disabled={codeBusy || !codeInput.trim()}
                        className="px-4 rounded-md text-sm font-medium text-white flex-shrink-0 disabled:opacity-40" style={{ backgroundColor: "#B52F3A" }}>
                        {codeBusy ? "…" : (lang === "th" ? "ใช้โค้ด" : "Apply")}
                      </button>
                    </div>
                    {codeErr && <p className="text-xs mt-2" style={{ color: "#B52F3A" }}>{codeErr}</p>}
                  </>
                )}
              </div>
            )}

            <div className="bg-white rounded-xl border p-4 mb-6 flex justify-center" style={{ borderColor: "#EADDD4" }}>
              <Calendar
                mode="single"
                selected={selectedDate}
                onSelect={(d) => { setSelectedDate(d); setSelectedTime(""); }}
                disabled={(date) =>
                  date < new Date(new Date().setHours(0, 0, 0, 0)) ||
                  !codeDayOk(date) ||
                  (addonLastDay !== null &&
                    !addonOfferedOn({ availableUntil: addonLastDay }, `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`))}
                className="rounded-md"
              />
            </div>
            {selectedDate && (
              <div>
                <p className="text-sm font-medium mb-3" style={{ color: "#6F574D" }}>
                  {loadingSlots ? u.loadingSlots : u.availableSlots}
                </p>
                <TimeSlotPicker
                  slots={timeSlots}
                  taken={new Set(takenSlots)}
                  selected={selectedTime}
                  onSelect={setSelectedTime}
                  disabled={loadingSlots}
                  lang={lang}
                  takenLabel={u.slotTaken}
                />
              </div>
            )}
          </div>
        )}

        {/* ── Step 3: Customer details ── */}
        {step === 3 && (
          <div>
            <h2 className="text-xl font-medium mb-6" style={{ color: "#45352F" }}>
              {u.details} <span className="text-base font-light" style={{ color: "#977A6F" }}>/ {u.detailsSub}</span>
            </h2>

            {/* Logged-in profile card (only shown if user came in via Line) */}
            {liff.ready && liff.isLoggedIn && liff.profile && (
              <div className="mb-4 rounded-xl border p-4 flex items-center gap-3" style={{ borderColor: "#BBF7D0", background: "#F0FFF4" }}>
                {liff.profile.pictureUrl && (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={liff.profile.pictureUrl} alt="" className="w-9 h-9 rounded-full" />
                )}
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-medium" style={{ color: "#45352F" }}>{liff.profile.displayName}</p>
                  <p className="text-xs" style={{ color: "#166534" }}>
                    {form.phone
                      ? (lang === "th" ? "ยินดีต้อนรับกลับ — กรอกข้อมูลให้แล้ว ✓" : "Welcome back — details pre-filled ✓")
                      : (lang === "th" ? "เข้าสู่ระบบด้วย LINE แล้ว" : "Signed in with LINE")}
                  </p>
                </div>
              </div>
            )}

            {lineName && (
              <div className="mb-3 rounded-xl border px-4 py-2.5 flex items-center gap-3" style={{ borderColor: "#BBF7D0", background: "#F0FFF4" }}>
                <span className="text-xs" style={{ color: "#166534" }}>
                  {lang === "th" ? "ชื่อ LINE:" : "LINE name:"}
                </span>
                <span className="text-sm font-medium" style={{ color: "#45352F" }}>{lineName}</span>
                <span className="text-xs ml-auto" style={{ color: "#A0A0A0" }}>
                  {lang === "th" ? "(เพื่อความถูกต้อง กรุณากรอกชื่อจริงด้านล่าง)" : "(please enter your real name below)"}
                </span>
              </div>
            )}
            <div className="bg-white rounded-xl border p-6 space-y-4" style={{ borderColor: "#EADDD4" }}>
              <div className="space-y-1.5">
                <Label htmlFor="name" style={{ color: "#5C4A42" }}>{u.name} <span className="text-red-500">*</span></Label>
                <Input id="name" placeholder={u.namePh} value={form.name} onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="nickname" style={{ color: "#5C4A42" }}>
                  {lang === "th" ? "ชื่อเล่น" : "Nickname"}
                  <span className="text-sm font-normal ml-1" style={{ color: "#977A6F" }}>{u.optional}</span>
                </Label>
                <Input id="nickname" placeholder={lang === "th" ? "เช่น แอม, บิ๊ก" : "e.g. Aim, Big"} value={form.nickname} onChange={(e) => setForm((f) => ({ ...f, nickname: e.target.value }))} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="phone" style={{ color: "#5C4A42" }}>{u.phone} <span className="text-red-500">*</span></Label>
                <Input id="phone" type="tel" placeholder="08X-XXX-XXXX" value={form.phone} onChange={(e) => setForm((f) => ({ ...f, phone: e.target.value }))} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="email" style={{ color: "#5C4A42" }}>{u.email} <span className="text-sm font-normal" style={{ color: "#977A6F" }}>{u.optional}</span></Label>
                <Input id="email" type="email" placeholder="you@email.com" value={form.email} onChange={(e) => setForm((f) => ({ ...f, email: e.target.value }))} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="notes" style={{ color: "#5C4A42" }}>{u.notes} <span className="text-sm font-normal" style={{ color: "#977A6F" }}>{u.optional}</span></Label>
                <Textarea id="notes" placeholder={u.notesPh} value={form.notes} onChange={(e) => setForm((f) => ({ ...f, notes: e.target.value }))} rows={3} />
              </div>
            </div>
          </div>
        )}

        {/* ── Step 4: Confirm ── */}
        {step === 4 && selectedService && selectedDate && (
          <div>
            <h2 className="text-xl font-medium mb-6" style={{ color: "#45352F" }}>
              {u.confirm} <span className="text-base font-light" style={{ color: "#977A6F" }}>/ {u.confirmSub}</span>
            </h2>
            <Card className="mb-4" style={{ borderColor: "#EADDD4" }}>
              <CardContent className="pt-6 space-y-3">
                {[
                  [u.branch, branch.name],
                  [u.service, lang === "th" ? selectedService.service.nameTh : (selectedService.service.name || selectedService.service.nameTh)],
                  [u.date, selectedDate.toLocaleDateString("th-TH", { weekday: "long", day: "numeric", month: "long", year: "numeric" })],
                  [u.time, `${selectedTime} — ${addMinutes(selectedTime, selectedService.duration)} น.`],
                  [u.duration, `${selectedService.duration} ${u.minutes}`],
                ].map(([label, value]) => (
                  <div key={label} className="flex justify-between items-start">
                    <span className="text-sm" style={{ color: "#977A6F" }}>{label}</span>
                    <span className="text-sm font-medium text-right max-w-[60%]" style={{ color: "#45352F" }}>{value}</span>
                  </div>
                ))}

                {(() => {
                  const promo = getServicePromotion(selectedService.serviceId, selectedDate);
                  if (!promo) return null;
                  return (
                    <div className="flex justify-between items-start">
                      <span className="text-sm" style={{ color: "#977A6F" }}>{lang === "th" ? "ราคาโปรโมชัน" : "Promotion price"}</span>
                      <span className="text-sm font-medium text-right" style={{ color: "#B52F3A" }}>
                        {formatPrice(promo.regularPrice)} · {u.memberPrice} {formatPrice(promo.memberPrice)}
                      </span>
                    </div>
                  );
                })()}

                {activeCode && (
                  <div className="flex justify-between items-start">
                    <span className="text-sm" style={{ color: "#977A6F" }}>{lang === "th" ? "โค้ด" : "Code"}</span>
                    <span className="text-sm font-medium text-right" style={{ color: "#B52F3A" }}>
                      {activeCode.code} · {codeValue}{codeOff >= (selectedService?.price ?? 0) ? ` (−${formatPrice(codeOff)})` : ""}
                    </span>
                  </div>
                )}

                {selectedAddonItems.length > 0 && (
                  <>
                    <hr style={{ borderColor: "#F1E4DC" }} />
                    <p className="text-xs font-semibold uppercase tracking-widest" style={{ color: "#B52F3A" }}>{u.addons}</p>
                    {selectedAddonItems.map((a) => (
                      <div key={a.id} className="flex justify-between">
                        <span className="text-sm" style={{ color: "#5C4A42" }}>{lang === "th" ? a.nameTh : (a.name || a.nameTh)}</span>
                        <span className="text-sm" style={{ color: "#5C4A42" }}>+{formatPrice(a.price)}</span>
                      </div>
                    ))}
                  </>
                )}

                <hr style={{ borderColor: "#F1E4DC" }} />
                {[
                  [u.name, form.name],
                  [u.phone, form.phone],
                  ...(form.email ? [[u.email, form.email]] : []),
                ].map(([label, value]) => (
                  <div key={label} className="flex justify-between">
                    <span className="text-sm" style={{ color: "#977A6F" }}>{label}</span>
                    <span className="text-sm font-medium" style={{ color: "#45352F" }}>{value}</span>
                  </div>
                ))}
              </CardContent>
            </Card>

            <div className="mb-4">
              <TermsConsentBlock
                checked={termsAccepted}
                onChange={setTermsAccepted}
                title={u.termsTitle}
                rules={lang === "th" ? BOOKING_TERMS_TH : BOOKING_TERMS_EN}
                label={u.termsLabel}
              />
            </div>

            {error && <p className="text-red-600 text-sm mb-4">{error}</p>}

            <button
              onClick={handleSubmit}
              disabled={loading || !termsAccepted}
              className="w-full h-12 rounded-xl text-base font-medium text-white transition-opacity disabled:opacity-50"
              style={{ backgroundColor: "#B52F3A" }}
            >
              {loading ? u.submitting : u.submitBtn}
            </button>
            {!termsAccepted && (
              <p className="text-center text-xs mt-3" style={{ color: "#977A6F" }}>
                {u.termsError}
              </p>
            )}
          </div>
        )}

        {/* Navigation buttons */}
        {step < 4 && (
          <div className="flex gap-3 mt-8">
            {step > 0 && (
              <Button variant="outline" onClick={() => setStep((s) => s - 1)} className="flex-1" style={{ borderColor: "#D8B4A3", color: "#6F574D" }}>
                <ArrowLeft className="w-4 h-4 mr-2" /> {u.back}
              </Button>
            )}
            <button
              onClick={() => setStep((s) => s + 1)}
              disabled={!canProceed()}
              className="flex-1 h-8 rounded-lg text-sm font-medium text-white transition-opacity disabled:opacity-40 flex items-center justify-center gap-1"
              style={{ backgroundColor: "#B52F3A" }}
            >
              {step === 3 ? u.review : u.next} <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* Sticky summary strip */}
        {selectedService && step > 0 && step < 4 && (
          <div className="mt-6 p-4 rounded-xl flex items-center justify-between text-sm" style={{ backgroundColor: "#FFF3ED" }}>
            <div>
              <p className="font-medium" style={{ color: "#45352F" }}>{lang === "th" ? selectedService.service.nameTh : (selectedService.service.name || selectedService.service.nameTh)}</p>
              <p style={{ color: "#977A6F" }}>{selectedService.duration} {u.minutes}</p>
            </div>
            {selectedDate && selectedTime && (
              <Badge style={{ backgroundColor: "#B52F3A", color: "white", border: "none" }}>
                {selectedDate.toLocaleDateString("th-TH", { day: "numeric", month: "short" })} {selectedTime}
              </Badge>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
