"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { Sparkles, Ticket, X } from "lucide-react";
import type { Branch, ServiceAddon } from "@/generated/prisma/client";
import { useLiff } from "@/hooks/useLiff";
import { onlineStartTimes } from "@/lib/slots";
import { branchHoursOn } from "@/lib/branch-hours";
import TimeSlotPicker from "@/components/TimeSlotPicker";
import { Input } from "@/components/ui/input";
import { useLang } from "@/components/LanguageProvider";
import TermsConsentBlock from "@/components/TermsConsentBlock";
import { BOOKING_TERMS_TH, BOOKING_TERMS_EN } from "@/lib/terms";
import { PROMO_CAMPAIGNS } from "@/lib/promotions";
import { COUPON_EXCLUDED_SKUS, quoteCoupon } from "@/lib/coupon-rules";
import {
  C, CARD, INPUT, INPUT_STYLE, DayStrip, FlowFooter, FlowHeader, MemberBadge, PersonHead, ServicePicker,
  baht, lineLogin, memberRate, nameOfAddon, nameOfService, offeredOn, priceOn, tilesOf, ymdOf, type BS,
} from "./booking-ui";

/** Booking for one person. Looks the same as GroupFlow (booking-ui.tsx) but also
 *  takes codes, campaign cards, a note to the salon, and works without LINE. */

interface Props {
  branch: Branch; branchServices: BS[]; addons: ServiceAddon[];
  /** Who is coming (BookingEntry.tsx), shown above the services. */
  modeSlot?: ReactNode;
}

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

function addMinutes(time: string, minutes: number): string {
  const [h, m] = time.split(":").map(Number), total = h * 60 + m + minutes;
  return `${String(Math.floor(total / 60) % 24).padStart(2, "0")}:${String(total % 60).padStart(2, "0")}`;
}

/** Whether a phone has member pricing (active membership or package) ON the
 *  appointment day — not merely today. */
async function fetchIsMember(phone: string, ymd: string): Promise<boolean> {
  try {
    const r = await fetch(`/api/membership?phone=${encodeURIComponent(phone)}&date=${ymd}`);
    return r.ok && (await r.json())?.hasMemberPricing === true;
  } catch {
    return false;
  }
}

const T = {
  th: {
    me: "ฉัน", meMember: "คุณเป็นสมาชิก ใช้ราคาสมาชิกให้แล้ว", notSigned: "เข้าสู่ระบบ LINE เพื่อใช้ราคาสมาชิกและรับแจ้งเตือน", login: "เข้าสู่ระบบ",
    when: "เลือกวันและเวลา", whenSub: "เลือกเวลาที่สะดวก", colorHours: "ย้อมผมให้บริการเฉพาะ 11:00–16:00 น.", loading: "กำลังโหลด...", min: "นาที",
    none: "วันนี้ไม่มีเวลาว่าง กรุณาเลือกวันอื่น", notThatDay: "บริการหรือบริการเสริมที่เลือกไม่เปิดให้นัดหมายในวันนี้ กรุณาเลือกวันอื่น",
    who: "ข้อมูลผู้จอง", whoSub: "ร้านจะแจ้งทุกอย่างทาง LINE ของคุณ", edit: "แก้ไข", name: "ชื่อ-นามสกุล", nick: "ชื่อเล่น", tel: "เบอร์โทร", notes: "หมายเหตุถึงร้าน", notesPh: "แจ้งความต้องการเพิ่มเติม",
    check: "ตรวจสอบการจอง", total: "ยอดรวม", saved: "ราคาสมาชิกช่วยประหยัด", code: "โค้ด", pay: "ชำระที่ร้าน", booker: "ผู้จอง",
    terms: "ข้อตกลงการจอง", agree: "ฉันได้อ่านและยอมรับข้อตกลงการจอง", next: "ถัดไป", confirm: "ยืนยันการจอง", sending: "กำลังจอง...",
    conflict: "เวลาที่เลือกถูกจองแล้ว กรุณาเลือกเวลาอื่น", fail: "เกิดข้อผิดพลาด กรุณาลองใหม่อีกครั้ง",
  },
  en: {
    me: "Me", meMember: "You're a member. Member price applied.", notSigned: "Sign in with LINE for member prices and updates", login: "Sign in",
    when: "Date & time", whenSub: "Choose a time", colorHours: "Hair color services available 11:00–16:00 only", loading: "Loading...", min: "min",
    none: "No free times on this day. Please try another day.", notThatDay: "The chosen service or add-on isn't offered on this day. Please try another day.",
    who: "Your details", whoSub: "We'll send everything to your LINE", edit: "Edit", name: "Full name", nick: "Nickname", tel: "Phone", notes: "Note to the salon", notesPh: "Any special requests",
    check: "Review booking", total: "Total", saved: "Member price saves you", code: "Code", pay: "Pay at the salon", booker: "Booked by",
    terms: "Booking terms", agree: "I have read and accept the booking terms", next: "Next", confirm: "Confirm booking", sending: "Booking...",
    conflict: "That time slot is already taken. Please choose another.", fail: "Something went wrong. Please try again.",
  },
};

export default function BookingFlow({ branch, branchServices, addons, modeSlot }: Props) {
  const router = useRouter();
  const { lang } = useLang();
  const t = T[lang];
  const liff = useLiff();

  // Campaign cards (lib/promotions.ts PROMO_CAMPAIGNS) for promotions running or coming
  // up. While a card is shown it is the single place to select that service.
  const today = ymdOf(new Date());
  const campaigns = PROMO_CAMPAIGNS.flatMap((card) => {
    const bs = today <= card.promotion.endsOn && branchServices.find((s) => s.serviceId === card.promotion.serviceId);
    return bs ? [{ card, bs }] : [];
  });
  const tiles = tilesOf(branchServices.filter((bs) => !campaigns.some((c) => c.bs.serviceId === bs.serviceId)));
  const first = tiles.find((x) => !x.sized);

  const [step, setStep] = useState(0);
  const [tile, setTile] = useState(first?.id ?? "");
  const [serviceId, setServiceId] = useState<string | null>(first?.list[0].serviceId ?? null);
  const [addonIds, setAddonIds] = useState<string[]>([]);
  const [day, setDay] = useState(today);
  const [time, setTime] = useState("");
  const [free, setFree] = useState<{ key: string; taken: string[] } | null>(null);
  const [form, setForm] = useState({ name: "", nickname: "", phone: "", email: "", notes: "" });
  const [known, setKnown] = useState(false);
  const [member, setMember] = useState<{ key: string; yes: boolean } | null>(null);
  const [terms, setTerms] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const sending = useRef(false);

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

  // Someone who has booked with this LINE account before doesn't type their details again.
  const uid = liff.profile?.userId, lineEmail = liff.profile?.email ?? "";
  useEffect(() => {
    if (!uid) return;
    let alive = true;
    fetch(`/api/customer/me?lineUserId=${encodeURIComponent(uid)}`)
      .then((r) => r.json())
      .then((c: { name: string; nickname: string | null; phone: string; email: string | null } | null) => {
        if (!alive || !c) return;
        setForm((f) => ({
          ...f, name: f.name || c.name, nickname: f.nickname || c.nickname || "", phone: f.phone || c.phone, email: c.email || "",
        }));
        setKnown(true);
      })
      .catch(() => {});
    return () => { alive = false; };
  }, [uid]);

  // Member price, judged on the appointment day.
  const phone = form.phone.trim(), phoneOk = phone.replace(/\D/g, "").length >= 9;
  const memberKey = `${phone}|${day}`;
  useEffect(() => {
    if (!phoneOk) return;
    let alive = true;
    const wait = setTimeout(() => void fetchIsMember(phone, day).then((yes) => { if (alive) setMember({ key: `${phone}|${day}`, yes }); }), 300);
    return () => { alive = false; clearTimeout(wait); };
  }, [phone, phoneOk, day]);
  const isMember = phoneOk && member?.key === memberKey && member.yes;

  const selected = branchServices.find((bs) => bs.serviceId === serviceId) ?? null;
  const chosenAddons = addons.filter((a) => addonIds.includes(a.id));
  const isHairColor = selected?.service.advanceBookingRequired ?? false;
  const hours = branchHoursOn(branch, day);
  const slots = isHairColor ? HAIR_COLOR_SLOTS : onlineStartTimes(hours.open, hours.close);
  /** The service and add-ons are all still offered on that day. */
  const offered = (ymd: string) => offeredOn(selected?.service.endsOn, ymd) && chosenAddons.every((a) => offeredOn(a.availableUntil, ymd));

  const freeKey = `${day}|${selected?.duration ?? ""}`;
  useEffect(() => {
    if (step !== 1) return;
    const [date, duration] = freeKey.split("|");
    let alive = true;
    fetch(`/api/availability?${new URLSearchParams({ branchId: branch.id, date, duration })}`)
      .then((r) => r.ok ? r.json() : Promise.reject(r))
      .then((d) => { if (alive) setFree({ key: freeKey, taken: d.taken ?? [] }); })
      .catch(() => { if (alive) { setFree(null); setError(T[lang].fail); } });
    return () => { alive = false; };
  }, [step, freeKey, branch.id, lang]);
  const taken = free?.key === freeKey ? new Set(free.taken) : null;

  const pickService = (tileId: string, id: string | null) => { setTile(tileId); setServiceId(id); setTime(""); };
  const pickDay = (ymd: string) => { setDay(ymd); setTime(""); setError(""); };

  // Membership / package / voucher purchases never take a coupon (COUPON_EXCLUDED_SKUS).
  const codeOffered = !!selected && !COUPON_EXCLUDED_SKUS.has(selected.serviceId) && codeOffers.some((o) => o.serviceIds.length > 0
    ? o.serviceIds.includes(selected.serviceId)
    : o.categories.length === 0 || o.categories.includes(selected.service.category));
  const activeCode = code && selected && code.forServiceId === selected.serviceId ? code : null;
  /** The code's day still has a slot (always true without a code). */
  const codeDayOk = (ymd: string) => {
    if (!activeCode) return true;
    const d = activeCode.days.find((x) => x.date === ymd);
    return !!d && (activeCode.dailyLimit == null || d.booked < activeCode.dailyLimit);
  };

  // The same sum the server makes when it saves the booking.
  const servicePrice = selected ? priceOn(selected, day, isMember) : 0;
  const fullPrice = servicePrice + chosenAddons.reduce((n, a) => n + a.price, 0);
  const codeOff = activeCode && selected
    ? quoteCoupon(activeCode, [
        { serviceId: selected.serviceId, category: selected.service.category, amountSatang: servicePrice },
        ...chosenAddons.map((a) => ({ serviceId: null, category: null, amountSatang: a.price })),
      ]).discountSatang
    : 0;
  const codeValue = codeOff >= servicePrice ? (lang === "th" ? "ฟรี" : "Free") : (lang === "th" ? `ลด ${baht(codeOff)}` : `${baht(codeOff)} off`);
  const total = Math.max(0, fullPrice - codeOff);
  const memberSaved = selected && isMember ? Math.max(0, priceOn(selected, day, false) - servicePrice) : 0;
  const loadCode = async (typed: string) => {
    if (!selected || !typed.trim()) return;
    setCodeBusy(true);
    setCodeErr("");
    try {
      const q = new URLSearchParams({ code: typed.trim(), branchId: branch.id, serviceId: selected.serviceId });
      const r = await fetch(`/api/coupons/quota?${q}`, { cache: "no-store" });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) {
        setCode(null);
        setCodeErr(d.error ?? (lang === "th" ? "ใช้โค้ดนี้ไม่ได้" : "This code can't be used"));
        return;
      }
      setCode({ ...d, forServiceId: selected.serviceId });
      setCodeInput("");
    } catch {
      setCodeErr(lang === "th" ? "เชื่อมต่อไม่สำเร็จ ลองใหม่อีกครั้ง" : "Connection failed — please try again");
    } finally {
      setCodeBusy(false);
    }
  };


  const ready = step === 0 ? !!selected
    : step === 1 ? !!time && !!taken && !taken.has(time) && codeDayOk(day) && offered(day)
    : step === 2 ? form.name.trim() !== "" && phoneOk
    : terms;
  const go = (n: number) => { setError(""); setStep(n); window.scrollTo(0, 0); };

  const submit = async () => {
    if (!selected || sending.current) return;
    sending.current = true; setLoading(true); setError("");
    try {
      const res = await fetch("/api/bookings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          branchId: branch.id, serviceId: selected.serviceId, staffId: null,
          date: day, startTime: time, endTime: addMinutes(time, selected.duration),
          totalPrice: fullPrice, addonIds,
          name: form.name, nickname: form.nickname || null, phone: form.phone, email: form.email || lineEmail || null, notes: form.notes || null,
          lineUserId: liff.profile?.userId || null, linePictureUrl: liff.profile?.pictureUrl || null, lineDisplayName: liff.profile?.displayName || null,
          termsAccepted: true,
          ...(activeCode ? { couponCode: activeCode.code } : {}),
        }),
      });
      if (res.ok) { router.push(`/confirm/${(await res.json()).id}`); return; }
      if (res.status !== 409) throw new Error();
      // A code problem (day just filled up, already used…) says so itself.
      const d = await res.json().catch(() => ({}));
      setTime(""); setFree(null); go(1);
      setError(d.coupon && d.error ? d.error : t.conflict);
      if (d.coupon && activeCode) void loadCode(activeCode.code);
    } catch {
      setError(t.fail);
    }
    sending.current = false; setLoading(false);
  };

  const shownName = form.nickname.trim() && form.nickname.trim() !== form.name.trim() ? `${form.nickname.trim()} · ${form.name.trim()}` : form.name.trim();
  const dayText = new Date(`${day}T12:00:00`).toLocaleDateString(lang === "th" ? "th-TH" : "en-GB", { weekday: "long", day: "numeric", month: "long" });
  const field = (key: "name" | "nickname" | "phone", label: string, extra: object) => (
    <label className="block text-sm mt-3 first:mt-0" style={{ color: "#6F574D" }}>{label}
      <input value={form[key]} onChange={(e) => setForm({ ...form, [key]: e.target.value })} className={INPUT} style={INPUT_STYLE} {...extra} />
    </label>
  );

  return (
    <div className="min-h-screen" style={{ backgroundColor: "#FFFAF7", color: C.text }}>
      <FlowHeader branchName={branch.name} step={step} />

      <div className="max-w-2xl mx-auto px-5 pt-5 pb-32">
        {step === 0 && (
          <>
            {modeSlot}
            {liff.ready && !liff.isLoggedIn && (
              <div className={`${CARD} flex items-center gap-3`} style={{ borderColor: C.line }}>
                <p className="flex-1 text-sm">{t.notSigned}</p>
                <button onClick={() => lineLogin(liff.login, `/book/${branch.id}`)} className="min-h-11 px-4 rounded-xl text-sm font-semibold text-white flex-shrink-0" style={{ background: "#06A94A" }}>{t.login}</button>
              </div>
            )}

            {campaigns.map(({ card, bs }) => {
              const th = lang === "th";
              const picked = selected?.id === bs.id;
              const promo = card.promotion;
              const listMember = memberRate(bs);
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
                          {th ? "ลูกค้าทั่วไป" : "Regular"} <span className="line-through opacity-75">{baht(bs.price)}</span>
                        </p>
                        <p className="text-4xl font-bold leading-none">{baht(promo.regularPrice)}</p>
                      </div>
                      <div className="pb-0.5 border-l pl-5" style={{ borderColor: "rgba(255,255,255,0.35)" }}>
                        <p className="text-xs" style={{ color: "#FFE4DB" }}>
                          {th ? "พิเศษสำหรับสมาชิก" : "Members"}{" "}
                          {listMember != null && listMember > promo.memberPrice && (
                            <span className="line-through opacity-75">{baht(listMember)}</span>
                          )}
                        </p>
                        <p className="text-2xl font-bold leading-none">{baht(promo.memberPrice)}</p>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => pickService(bs.serviceId, bs.serviceId)}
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
            <div className={CARD} style={{ borderColor: C.line }}>
              <PersonHead name={form.nickname || form.name} title={t.me} member={isMember} />
              {isMember && <p className="text-sm rounded-xl px-3 py-2 mb-3" style={{ background: C.sand, color: C.good }}>{t.meMember}</p>}
              <ServicePicker tiles={tiles} tile={tile} serviceId={serviceId} onPick={pickService} addons={addons} addonIds={addonIds} onAddons={setAddonIds} member={isMember} day={day} />
            </div>
          </>
        )}

        {step === 1 && (
          <>
            <h2 className="text-2xl font-semibold">{t.when}</h2>
            <p className="text-sm mb-4" style={{ color: C.muted }}>{isHairColor ? t.colorHours : t.whenSub}</p>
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
                          ? `ใช้ได้ทุกวัน ${new Date(activeCode.days[0].date + "T12:00:00").toLocaleDateString("th-TH", { day: "numeric", month: "short" })} – ${new Date(activeCode.days[activeCode.days.length - 1].date + "T12:00:00").toLocaleDateString("th-TH", { day: "numeric", month: "short", year: "numeric" })} — เลือกวันด้านล่าง`
                          : `Works every day ${new Date(activeCode.days[0].date + "T12:00:00").toLocaleDateString("en-GB", { day: "numeric", month: "short" })} – ${new Date(activeCode.days[activeCode.days.length - 1].date + "T12:00:00").toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })} — pick a day below`}
                      </p>
                    ) : (
                      <div className="flex flex-wrap gap-1.5">
                        {activeCode.days.map((d) => {
                          const left = activeCode.dailyLimit == null ? null : Math.max(0, activeCode.dailyLimit - d.booked);
                          const full = left === 0;
                          const picked = day === d.date;
                          return (
                            <button key={d.date} type="button" disabled={full}
                              onClick={() => pickDay(d.date)}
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
                    {!codeDayOk(day) && (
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
            <DayStrip day={day} onPick={pickDay} blocked={(ymd) => !codeDayOk(ymd) || !offered(ymd)} />
            {!offered(day) ? <p className="text-sm text-center py-8" style={{ color: C.muted }}>{t.notThatDay}</p>
              : !taken ? <p className="text-sm text-center py-8" style={{ color: C.muted }}>{error ? "" : t.loading}</p>
              : slots.every((s) => taken.has(s)) ? <p className="text-sm text-center py-8" style={{ color: C.muted }}>{t.none}</p>
              : <TimeSlotPicker slots={slots} taken={taken} selected={time} onSelect={setTime} lang={lang} />}
            {time && selected && (
              <div className="rounded-2xl p-4 mt-4" style={{ background: C.soft }}>
                <p className="font-semibold mb-1">{dayText}</p>
                <div className="flex gap-3 py-1 text-[15px]"><b className="font-semibold w-12">{time}</b><span className="flex-1 min-w-0">{nameOfService(selected, lang)}</span><span className="flex-shrink-0">{selected.duration} {t.min}</span></div>
              </div>
            )}
          </>
        )}

        {step === 2 && (
          <>
            <h2 className="text-2xl font-semibold">{t.who}</h2>
            <p className="text-sm mb-4" style={{ color: C.muted }}>{liff.isLoggedIn ? t.whoSub : ""}</p>
            <div className={CARD} style={{ borderColor: C.line }}>
              {known ? (
                <div className="flex items-start gap-3">
                  <div className="flex-1 min-w-0"><p className="font-medium break-words">{shownName}</p><p className="text-sm" style={{ color: C.muted }}>{form.phone}</p></div>
                  <button onClick={() => setKnown(false)} className="text-sm min-h-11 px-2" style={{ color: "#9B2530" }}>{t.edit}</button>
                </div>
              ) : <>
                {field("name", t.name, { autoComplete: "name", maxLength: 60 })}
                {field("nickname", t.nick, { maxLength: 40 })}
                {field("phone", t.tel, { type: "tel", autoComplete: "tel", placeholder: "08x-xxx-xxxx" })}
              </>}
            </div>
            <div className={CARD} style={{ borderColor: C.line }}>
              <label className="block text-sm" style={{ color: "#6F574D" }}>{t.notes}
                <textarea rows={3} value={form.notes} placeholder={t.notesPh} onChange={(e) => setForm({ ...form, notes: e.target.value })} className={INPUT} style={INPUT_STYLE} />
              </label>
            </div>
          </>
        )}

        {step === 3 && selected && (
          <>
            <h2 className="text-2xl font-semibold">{t.check}</h2>
            <p className="text-sm mb-4" style={{ color: C.muted }}>{dayText}</p>
            <div className={CARD} style={{ borderColor: C.line }}>
              <div className="flex gap-3 py-2 text-[15px]">
                <b className="font-semibold w-12 flex-shrink-0">{time}</b>
                <div className="flex-1 min-w-0">
                  <p className="break-words"><b className="font-semibold mr-1.5">{form.nickname.trim() || form.name.trim()}</b>{isMember && <MemberBadge />}</p>
                  <p className="text-sm" style={{ color: C.muted }}>{nameOfService(selected, lang)}</p>
                  {chosenAddons.map((a) => <p key={a.id} className="text-sm" style={{ color: C.muted }}>+ {nameOfAddon(a, lang)}</p>)}
                </div>
                <b className="font-semibold">{baht(fullPrice)}</b>
              </div>
              {activeCode && <div className="flex justify-between gap-3 py-1 text-[15px]" style={{ color: C.red }}><span>{t.code} {activeCode.code}</span><span>−{baht(codeOff)}</span></div>}
              <div className="flex justify-between border-t mt-2 pt-3 text-lg" style={{ borderColor: C.line }}><span>{t.total}</span><b className="font-semibold">{baht(total)}</b></div>
              {memberSaved > 0 && <p className="text-sm mt-1" style={{ color: C.good }}>{t.saved} {baht(memberSaved)}</p>}
              <p className="text-[13px] mt-1" style={{ color: C.muted }}>{t.pay}</p>
            </div>
            <div className={CARD} style={{ borderColor: C.line }}>
              <p className="text-sm" style={{ color: C.muted }}>{t.booker}</p><p className="break-words">{shownName} {form.phone}</p>
              {form.notes.trim() && <p className="text-sm mt-1 break-words" style={{ color: C.muted }}>{form.notes}</p>}
            </div>
            <TermsConsentBlock checked={terms} onChange={setTerms} title={t.terms} rules={lang === "th" ? BOOKING_TERMS_TH : BOOKING_TERMS_EN} label={t.agree} />
          </>
        )}

        {error && <p role="alert" className="text-sm mt-4 rounded-xl px-3 py-2.5" style={{ background: "#FEECEC", color: "#991B1B" }}>{error}</p>}
      </div>

      <FlowFooter onBack={step > 0 ? () => go(step - 1) : undefined} onNext={() => step === 3 ? void submit() : go(step + 1)} disabled={!ready} busy={loading}>
        {step === 0 ? `${t.next}  ${baht(fullPrice)}` : step === 1 ? t.next : step === 2 ? t.check : loading ? t.sending : t.confirm}
      </FlowFooter>
    </div>
  );
}
