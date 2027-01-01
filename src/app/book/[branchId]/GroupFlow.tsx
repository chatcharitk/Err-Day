"use client";

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import type { Branch, BranchService, Service, ServiceAddon } from "@/generated/prisma/client";
import { useLang } from "@/components/LanguageProvider";
import { useLiff } from "@/hooks/useLiff";
import TermsConsentBlock from "@/components/TermsConsentBlock";
import TimeSlotPicker from "@/components/TimeSlotPicker";
import { BOOKING_TERMS_EN, BOOKING_TERMS_TH } from "@/lib/terms";
import { resolveServicePrice } from "@/lib/promotions";
import { CATEGORY_ORDER, LENGTH_BASED_CATEGORIES } from "./BookingFlow";
import { DoneIcon, PersonIcon, ServiceIcon } from "./group-icons";

/**
 * Booking for several people, or for a friend. The server decides times and
 * prices (/api/bookings/group); what is shown before the last page is a preview.
 */

type BS = BranchService & { service: Service };
interface Props {
  branch: Branch; branchServices: BS[]; addons: ServiceAddon[];
  /** false = the booker isn't coming. */
  attending: boolean;
  modeSlot: ReactNode;
}
type Found = { found: boolean; nickname: string | null; member: boolean } | "busy" | { error: string };
interface Person { key: number; phone: string; name: string; autoName: string; tile: string; serviceId: string | null; addonIds: string[] }
interface Quote { people: { start: string; end: string; price: number; saved: number; member: boolean }[]; total: number; saved: number }
interface Me { name: string; nickname: string | null; phone: string }

const C = { red: "#B52F3A", text: "#45352F", muted: "#80675C", line: "#EADDD4", soft: "#FFF1EE", sand: "#FAF3E8", good: "#1F6B3A" };
const AVATARS = ["#8B4A45", "#8A7365", "#6E7B6C", "#6F6A7D"];
const DAYS_AHEAD = 60;

const baht = (satang: number) => `฿${(satang / 100).toLocaleString()}`;
const digits = (v: string) => v.replace(/\D/g, "").replace(/^66(?=\d{9}$)/, "0");
const ymd = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const memberRate = (bs: BS) => bs.service.memberPrice && bs.service.memberPrice > 0 ? bs.service.memberPrice
  : bs.service.memberDiscountPercent > 0 ? Math.round(bs.price * (1 - bs.service.memberDiscountPercent / 100)) : null;

/** "ย้อมสี Milbon Ordeve — ขนาด S (ยาวถึงติ่งหู)" → title, size and note; "เคราติน (S)" likewise. */
function splitSize(name: string) {
  const dash = name.match(/^(.*?)\s*[—–]\s*(?:ขนาด\s*|size\s*)?([^()]+?)\s*(?:\((.+)\))?$/i);
  if (dash) return { title: dash[1], size: dash[2].replace(/\s*size$/i, ""), note: dash[3] ?? "" };
  const tail = name.match(/^(.*?)\s*\(([^()]+)\)$/);
  return tail ? { title: tail[1], size: tail[2], note: "" } : { title: name, size: name, note: "" };
}

const T = {
  th: {
    book: "จองคิว", friendHint: "คุณเป็นคนจอง แต่ไม่ได้มาใช้บริการเอง", me: "ฉัน", friend: "เพื่อน", nth: (n: number) => `เพื่อนคนที่ ${n}`,
    member: "สมาชิก", remove: "ลบ", meMember: "คุณเป็นสมาชิก ใช้ราคาสมาชิกให้แล้ว", phone: "เบอร์โทรเพื่อน", nick: "ชื่อเล่น", nickPh: "ชื่อเล่นเพื่อน",
    lookHint: "ใส่เบอร์แล้วชื่อและราคาสมาชิกจะขึ้นให้เอง", busy: "กำลังค้นหา...", isMember: "พบสมาชิก ใช้ราคาสมาชิกให้แล้ว", isKnown: "พบข้อมูลลูกค้า ใช้ราคาปกติ",
    isNew: "ยังไม่เคยมาที่ร้าน พิมพ์ชื่อเล่นได้เลย", samePhone: "เบอร์นี้ซ้ำกับอีกคน ใช้เบอร์ของแต่ละคน หรือเว้นว่างไว้", shortPhone: "เบอร์ยังไม่ครบ 10 หลัก",
    service: "บริการ", length: "เลือกความยาวผม", addons: "บริการเสริม", add: "+ เพิ่มเพื่อนอีกคน", full: (n: number) => `สาขานี้จองพร้อมกันได้ไม่เกิน ${n} คน`,
    lengthNote: (h: string) => `ใช้เวลาประมาณ ${h} ราคาอาจเปลี่ยนตามความยาวและสภาพผมจริง ช่างประเมินที่ร้านก่อนเริ่ม`, hours: (n: number) => `${n} ชั่วโมง`, min: "นาที",
    when: "เลือกวันและเวลา", whenSub: (n: number) => n > 1 ? `แสดงเฉพาะเวลาที่รับได้ครบ ${n} คน` : "เลือกเวลาที่สะดวก", today: "วันนี้", loading: "กำลังโหลด...", none: "วันนี้ไม่มีเวลาที่รับได้ครบทุกคน กรุณาเลือกวันอื่น",
    together: "เริ่มพร้อมกันทุกคน", stagger: "บางคนเริ่มช้ากว่ากันเล็กน้อย เพื่อให้มีที่ครบทุกคน",
    who: "ข้อมูลผู้จอง", whoSub: "ร้านจะแจ้งทุกอย่างทาง LINE ของคุณ", name: "ชื่อ", tel: "เบอร์โทร",
    check: "ตรวจสอบการจอง", total: (n: number) => `รวม ${n} คน`, saved: "ราคาสมาชิกช่วยประหยัด", pay: "ชำระที่ร้าน จ่ายรวมหรือแยกจ่ายก็ได้", booker: "ผู้จอง",
    terms: "ข้อตกลงการจอง", agree: "ฉันได้อ่านและยอมรับข้อตกลงนี้แทนทุกคนในกลุ่ม", back: "กลับ", next: "ถัดไป", confirm: (n: number) => `ยืนยันการจอง ${n} คน`, sending: "กำลังจอง...",
    done: (n: number) => `จองเรียบร้อย ${n} คน`, doneSub: "ส่งรายละเอียดทุกคนไปที่ LINE ของคุณแล้ว", manage: "ดูหรือเปลี่ยนการจอง", home: "กลับหน้าแรก",
    login: "เข้าสู่ระบบ LINE เพื่อจองให้หลายคน", loginSub: "ร้านจะส่งรายละเอียดทุกคนไปที่ LINE ของคุณ และคุณย้ายหรือยกเลิกได้เอง", loginBtn: "เข้าสู่ระบบด้วย LINE",
    fail: "เกิดข้อผิดพลาด กรุณาลองใหม่อีกครั้ง",
  },
  en: {
    book: "Book", friendHint: "You're booking, but not coming yourself", me: "Me", friend: "Friend", nth: (n: number) => `Friend ${n}`,
    member: "Member", remove: "Remove", meMember: "You're a member. Member price applied.", phone: "Friend's phone", nick: "Nickname", nickPh: "Friend's nickname",
    lookHint: "Enter a number to fill in the name and member price", busy: "Looking up...", isMember: "Member found. Member price applied.", isKnown: "Customer found. Regular price.",
    isNew: "New to the salon. Just type a nickname.", samePhone: "This number is used for someone else here. Use each person's own, or leave it blank.", shortPhone: "The number needs 10 digits",
    service: "Service", length: "Choose hair length", addons: "Add-ons", add: "+ Add another friend", full: (n: number) => `This branch takes up to ${n} people at once`,
    lengthNote: (h: string) => `Takes about ${h}. The price may change with your actual hair length and condition; your stylist will check before starting.`, hours: (n: number) => `${n} hours`, min: "min",
    when: "Date & time", whenSub: (n: number) => n > 1 ? `Showing times that fit all ${n} people` : "Choose a time", today: "Today", loading: "Loading...", none: "No time fits everyone on this day. Please try another day.",
    together: "Everyone starts together", stagger: "Some people start slightly later so there is room for everyone",
    who: "Your details", whoSub: "We'll send everything to your LINE", name: "Name", tel: "Phone",
    check: "Review booking", total: (n: number) => `Total for ${n}`, saved: "Member prices save you", pay: "Pay at the salon, together or separately", booker: "Booked by",
    terms: "Booking terms", agree: "I have read and accept these terms for everyone in the group", back: "Back", next: "Next", confirm: (n: number) => `Confirm for ${n}`, sending: "Booking...",
    done: (n: number) => `Booked for ${n}`, doneSub: "We've sent everyone's details to your LINE", manage: "View or change booking", home: "Back to home",
    login: "Sign in with LINE to book for others", loginSub: "We'll send everyone's details to your LINE, and you can move or cancel the booking yourself", loginBtn: "Sign in with LINE",
    fail: "Something went wrong. Please try again.",
  },
};

export default function GroupFlow({ branch, branchServices, addons, attending, modeSlot }: Props) {
  const { lang, toggle } = useLang();
  const t = T[lang];
  const liff = useLiff();
  const token = liff.accessToken;
  const max = Math.min(4, branch.onlineCap ?? 4);

  // One tile per service; services priced by hair length share a tile.
  const tiles = useMemo(() => CATEGORY_ORDER.flatMap((category) => {
    const list = branchServices.filter((bs) => bs.service.category === category);
    if (list.length === 0) return [];
    const byPrice = [...list].sort((a, b) => a.price - b.price);
    return LENGTH_BASED_CATEGORIES.has(category)
      ? [{ id: category, category, list: byPrice, sized: true }]
      : byPrice.map((bs) => ({ id: bs.serviceId, category, list: [bs], sized: false }));
  }), [branchServices]);
  const first = tiles.find((x) => !x.sized);
  const nextKey = useRef(2);
  const blank = (key: number): Person => ({ key, phone: "", name: "", autoName: "", tile: first?.id ?? "", serviceId: first?.list[0].serviceId ?? null, addonIds: [] });

  const [step, setStep] = useState(0);
  const [people, setPeople] = useState<Person[]>(() => attending ? [blank(0), blank(1)] : [blank(0)]);
  const [found, setFound] = useState<Record<string, Found>>({});
  const [me, setMe] = useState<Me | null>(null);
  const [form, setForm] = useState({ name: "", phone: "" });
  const [meMember, setMeMember] = useState(false);
  const [day, setDay] = useState(() => ymd(new Date()));
  const [time, setTime] = useState("");
  const [free, setFree] = useState<{ key: string; slots: string[]; plans: Record<string, string[]> } | null>(null);
  const [quote, setQuote] = useState<Quote | null>(null);
  const [terms, setTerms] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const sending = useRef(false);

  const call = async <R,>(url: string, body: unknown): Promise<R> => {
    const res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json", "x-line-token": token ?? "" }, body: JSON.stringify(body) });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw Object.assign(new Error(data.message?.[lang] ?? t.fail), { code: data.error });
    return data;
  };
  const say = (e: unknown) => setError(e instanceof Error && "code" in e ? e.message : t.fail);

  // The booker's own record, when this LINE account has one.
  const uid = liff.profile?.userId, lineName = liff.profile?.displayName ?? "";
  useEffect(() => {
    if (!uid) return;
    let on = true;
    (async () => {
      const c: Me | null = await fetch(`/api/customer/me?lineUserId=${encodeURIComponent(uid)}`).then((r) => r.json()).catch(() => null);
      if (!on) return;
      if (!c) { setForm((f) => ({ ...f, name: f.name || lineName })); return; }
      setMe(c);
      const m = await fetch(`/api/membership?phone=${encodeURIComponent(c.phone)}`).then((r) => r.ok ? r.json() : null).catch(() => null);
      if (on) setMeMember(m?.hasMemberPricing === true);
    })();
    return () => { on = false; };
  }, [uid, lineName]);

  const isMe = (i: number) => attending && i === 0;
  const myName = me ? (me.nickname || me.name) : form.name.trim();
  const nameOf = (p: Person, i: number) => isMe(i) ? (myName || t.me) : p.name.trim();
  const hit = (p: Person) => { const f = found[digits(p.phone)]; return f && f !== "busy" && "found" in f ? f : null; };
  const isMember = (p: Person, i: number) => isMe(i) ? meMember : !!hit(p)?.member;
  const service = (p: Person) => branchServices.find((bs) => bs.serviceId === p.serviceId);
  const priceOf = (bs: BS, member: boolean) => resolveServicePrice({ serviceId: bs.serviceId, appointmentDate: day, listPrice: bs.price, memberPrice: memberRate(bs), isMember: member });
  const cost = (p: Person, i: number) => {
    const bs = service(p);
    return (bs ? priceOf(bs, isMember(p, i)) : 0) + addons.filter((a) => p.addonIds.includes(a.id)).reduce((n, a) => n + a.price, 0);
  };
  const label = (bs: BS) => lang === "th" ? bs.service.nameTh : (bs.service.name || bs.service.nameTh);

  const change = (i: number, patch: Partial<Person>) => setPeople((ps) => ps.map((p, k) => k === i ? { ...p, ...patch } : p));
  const changeService = (i: number, patch: Partial<Person>) => { change(i, patch); setTime(""); };

  /** Fills the nickname in, or takes back one we filled; a name someone typed is never touched. */
  const fillName = (num: string, nickname: string | null) => setPeople((ps) => ps.map((p) =>
    digits(p.phone) !== num || !nickname || (p.name.trim() && p.name !== p.autoName) ? p : { ...p, name: nickname, autoName: nickname }));
  const typePhone = async (i: number, phone: string) => {
    const p = people[i], num = digits(phone);
    change(i, { phone, ...(p.autoName && p.name === p.autoName && digits(p.phone) !== num ? { name: "", autoName: "" } : {}) });
    if (!/^0\d{9}$/.test(num)) return;
    const known = found[num];
    if (known === "busy") return;
    if (known && "found" in known) { fillName(num, known.nickname); return; }
    setFound((f) => ({ ...f, [num]: "busy" }));
    try {
      const r = await call<Exclude<Found, "busy" | { error: string }>>("/api/customer/friend-lookup", { phone: num });
      setFound((f) => ({ ...f, [num]: r }));
      fillName(num, r.nickname);
    } catch (e) {
      setFound((f) => ({ ...f, [num]: { error: e instanceof Error ? e.message : t.fail } }));
    }
  };
  const phoneProblem = (p: Person, i: number) => {
    const num = digits(p.phone);
    if (!num) return null;
    if (num === digits(me?.phone ?? form.phone) || people.some((q, k) => k !== i && !isMe(k) && digits(q.phone) === num)) return t.samePhone;
    return /^0\d{9}$/.test(num) ? null : t.shortPhone;
  };
  const phoneNote = (p: Person, i: number): { text: string; tone: "good" | "muted" | "bad" } => {
    const num = digits(p.phone), f = found[num], problem = phoneProblem(p, i);
    if (problem === t.samePhone) return { text: problem, tone: "bad" };
    if (!/^0\d{9}$/.test(num) || !f) return { text: t.lookHint, tone: "muted" };
    if (f === "busy") return { text: t.busy, tone: "muted" };
    if ("error" in f) return { text: f.error, tone: "bad" };
    return f.member ? { text: t.isMember, tone: "good" } : { text: f.found ? t.isKnown : t.isNew, tone: f.found ? "good" : "muted" };
  };

  // Times that fit everyone, for the chosen day and services.
  const serviceIds = people.map((p) => p.serviceId ?? "").join(",");
  const freeKey = `${day}|${serviceIds}`;
  useEffect(() => {
    if (step !== 1) return;
    let on = true;
    fetch("/api/bookings/group/availability", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ branchId: branch.id, date: day, serviceIds: serviceIds.split(",") }),
    }).then((r) => r.ok ? r.json() : Promise.reject(r)).then((d) => { if (on) setFree({ key: freeKey, ...d }); })
      .catch(() => { if (on) { setFree({ key: freeKey, slots: [], plans: {} }); setError(T[lang].fail); } });
    return () => { on = false; };
  }, [step, day, serviceIds, freeKey, branch.id, lang]);
  const shown = free?.key === freeKey ? free : null;
  const plan = time ? shown?.plans[time] : undefined;

  const request = () => ({
    branchId: branch.id, date: day, startTime: time, attending, booker: me ? {} : form,
    people: people.map((p, i) => ({ name: isMe(i) ? "" : p.name, phone: isMe(i) ? "" : digits(p.phone), serviceId: p.serviceId, addonIds: p.addonIds })),
  });
  const go = (n: number) => { setError(""); setStep(n); window.scrollTo(0, 0); };
  const next = async () => {
    if (sending.current) return;
    if (step < 2) { go(step + 1); return; }
    sending.current = true; setBusy(true); setError("");
    try {
      if (step === 2) {
        setQuote(await call<Quote>("/api/bookings/group", { ...request(), dryRun: true }));
        setTerms(false);
        go(3);
      } else if (quote) {
        await call("/api/bookings/group", { ...request(), termsAccepted: terms, expectStarts: quote.people.map((p) => p.start), expectTotal: quote.total });
        go(4);
      }
    } catch (e) {
      const code = (e as { code?: string }).code;
      if (code === "taken") { setTime(""); setFree(null); go(1); }
      if (code === "price_changed") go(2);
      say(e);
    } finally { sending.current = false; setBusy(false); }
  };
  const ready = step === 0 ? people.every((p, i) => !!p.serviceId && (isMe(i) || (p.name.trim() && !phoneProblem(p, i))))
    : step === 1 ? !!plan
    : step === 2 ? !!me || (form.name.trim() !== "" && /^0\d{8,9}$/.test(digits(form.phone)))
    : terms;

  const login = () => {
    const back = `/book/${branch.id}?who=${attending ? "group" : "friend"}`;
    if (/Mobi|Android|iPhone|iPad|iPod/i.test(navigator.userAgent)) {
      window.location.href = `https://liff.line.me/${process.env.NEXT_PUBLIC_LIFF_ID ?? ""}${back}`;
    } else {
      window.history.replaceState(null, "", back);
      liff.login();
    }
  };

  const days = useMemo(() => Array.from({ length: DAYS_AHEAD }, (_, i) => { const d = new Date(); d.setHours(12, 0, 0, 0); d.setDate(d.getDate() + i); return d; }), []);
  const dayText = new Date(`${day}T12:00:00`).toLocaleDateString(lang === "th" ? "th-TH" : "en-GB", { weekday: "long", day: "numeric", month: "long" });

  const card = "bg-white rounded-2xl border p-4 mb-3";
  const input = "w-full mt-1 rounded-xl border-[1.5px] px-3 py-2.5 text-base bg-white outline-none focus-visible:border-[#B52F3A]";
  const badge = <span className="text-xs font-medium rounded-full px-2.5 py-0.5" style={{ background: "#F3E6D3", color: "#6B4A1F" }}>{t.member}</span>;
  const pickStyle = (on: boolean) => ({ borderColor: on ? C.red : C.line, background: on ? C.soft : "white" });

  return (
    <div className="min-h-screen" style={{ backgroundColor: "#FFFAF7", color: C.text }}>
      <div className="bg-white border-b px-6 py-4" style={{ borderColor: C.line }}>
        <div className="max-w-2xl mx-auto flex items-center gap-3">
          <Link href="/?tab=book" replace aria-label={t.back} style={{ color: "#6F574D" }}><ArrowLeft className="w-5 h-5" /></Link>
          <div className="flex-1 min-w-0">
            <p className="text-xs" style={{ color: C.muted }}>{t.book}</p>
            <h1 className="text-base font-medium">{branch.name}</h1>
          </div>
          <button onClick={toggle} className="text-xs font-medium px-3 py-1 rounded-full border-2" style={{ borderColor: "#D8B4A3", color: "#6F574D" }}>{lang === "th" ? "EN" : "TH"}</button>
        </div>
        <div className="max-w-2xl mx-auto flex gap-1.5 mt-3" aria-hidden="true">
          {[0, 1, 2, 3].map((i) => <i key={i} className="flex-1 h-1 rounded-full" style={{ background: i <= step ? C.red : "#F1E4DC" }} />)}
        </div>
      </div>

      <div className="max-w-2xl mx-auto px-5 pt-5 pb-32">
        {step === 0 && modeSlot}

        {liff.ready && !liff.isLoggedIn && step < 4 && (
          <div className={`${card} text-center`} style={{ borderColor: C.line }}>
            <p className="font-medium">{t.login}</p>
            <p className="text-sm mt-1 mb-4" style={{ color: C.muted }}>{t.loginSub}</p>
            <button onClick={login} className="w-full min-h-12 rounded-xl font-semibold text-white" style={{ background: "#06A94A" }}>{t.loginBtn}</button>
          </div>
        )}

        {liff.isLoggedIn && step === 0 && <>
          {!attending && <p className="text-sm mb-4" style={{ color: C.muted }}>{t.friendHint}</p>}
          {people.map((p, i) => {
            const mine = isMe(i), member = isMember(p, i), note = phoneNote(p, i);
            const title = mine ? t.me : people.length - (attending ? 1 : 0) > 1 ? t.nth(attending ? i : i + 1) : t.friend;
            const initial = [...nameOf(p, i).replace(/^[เแโใไ]/, "")][0];
            const sizes = tiles.find((x) => x.id === p.tile && x.sized);
            return (
              <div key={p.key} className={card} style={{ borderColor: C.line }}>
                <div className="flex items-center gap-2.5 mb-3">
                  <span className="w-9 h-9 rounded-full grid place-items-center text-white font-semibold flex-shrink-0" style={{ background: AVATARS[i] }} aria-hidden="true">
                    {(mine ? myName : p.name.trim()) && initial ? initial : <PersonIcon className="w-6 h-6" />}
                  </span>
                  <p className="flex-1 font-semibold">{title}</p>
                  {member && badge}
                  {people.length > (attending ? 2 : 1) && !mine && (
                    <button onClick={() => { setPeople((ps) => ps.filter((_, k) => k !== i)); setTime(""); }} className="text-sm min-h-11 px-2" style={{ color: C.muted }}>{t.remove}</button>
                  )}
                </div>

                {mine ? member && <p className="text-sm rounded-xl px-3 py-2 mb-3" style={{ background: C.sand, color: C.good }}>{t.meMember}</p> : (
                  <div className="mb-3">
                    <label className="block text-sm" style={{ color: "#6F574D" }}>{t.phone}
                      <input type="tel" inputMode="tel" autoComplete="off" value={p.phone} placeholder="08x-xxx-xxxx" className={input} style={{ borderColor: C.line, color: C.text }}
                        onChange={(e) => void typePhone(i, e.target.value)} />
                    </label>
                    <p className="text-sm mt-1.5" role="status" style={{ color: note.tone === "good" ? C.good : note.tone === "bad" ? "#B4232A" : C.muted }}>{note.text}</p>
                    <label className="block text-sm mt-3" style={{ color: "#6F574D" }}>{t.nick}
                      <input autoComplete="off" maxLength={40} value={p.name} placeholder={t.nickPh} className={input} style={{ borderColor: C.line, color: C.text }}
                        onChange={(e) => change(i, { name: e.target.value })} />
                    </label>
                  </div>
                )}

                <p className="text-sm mb-1.5" style={{ color: "#6F574D" }}>{t.service}</p>
                <div className="grid grid-cols-2 gap-2">
                  {tiles.map((tile) => {
                    const on = p.tile === tile.id, bs = tile.list[0], price = priceOf(bs, member);
                    return (
                      <button key={tile.id} type="button" aria-pressed={on} className="rounded-2xl border-2 px-2 py-2.5 flex flex-col items-center gap-1 text-[13px] leading-snug" style={pickStyle(on)}
                        onClick={() => { if (!on) changeService(i, { tile: tile.id, serviceId: tile.sized ? null : bs.serviceId }); }}>
                        <ServiceIcon category={tile.category} className="w-9 h-9" />
                        <span>{tile.sized ? splitSize(label(bs)).title : label(bs)}</span>
                        {!tile.sized && <span className="mt-auto text-[15px] font-semibold">{baht(price)}{price < bs.price && <s className="ml-1 text-xs font-normal" style={{ color: C.muted }}>{baht(bs.price)}</s>}</span>}
                      </button>
                    );
                  })}
                </div>
                {sizes && (
                  <div className="rounded-xl p-3 mt-2 space-y-1.5" style={{ background: C.sand }}>
                    <p className="text-sm">{t.length}</p>
                    {sizes.list.map((bs) => {
                      const on = p.serviceId === bs.serviceId, s = splitSize(label(bs));
                      return (
                        <button key={bs.serviceId} type="button" aria-pressed={on} onClick={() => changeService(i, { serviceId: bs.serviceId })}
                          className="w-full min-h-11 rounded-xl border-2 px-3 py-1.5 flex items-center gap-2.5 text-sm text-left" style={pickStyle(on)}>
                          <b className="font-semibold min-w-9">{s.size}</b>
                          <span className="flex-1" style={{ color: C.muted }}>{s.note}</span>
                          <b className="font-semibold">{baht(priceOf(bs, member))}</b>
                        </button>
                      );
                    })}
                    <p className="text-[13px] pt-1" style={{ color: C.muted }}>{t.lengthNote(t.hours(Math.round(sizes.list[0].duration / 30) / 2))}</p>
                  </div>
                )}

                <details className="mt-1">
                  <summary className="text-sm py-3 cursor-pointer" style={{ color: "#9B2530" }}>{t.addons}</summary>
                  {addons.filter((a) => !a.id.startsWith("addon-pjoli-color")).map((a) => (
                    <label key={a.id} className="flex items-center gap-3 min-h-11 text-[15px]">
                      <input type="checkbox" className="w-5 h-5 flex-shrink-0 accent-[#B52F3A]" checked={p.addonIds.includes(a.id)}
                        onChange={(e) => change(i, { addonIds: e.target.checked ? [...p.addonIds, a.id] : p.addonIds.filter((x) => x !== a.id) })} />
                      <span className="flex-1">{lang === "th" ? a.nameTh : (a.name || a.nameTh)}</span><span>+{baht(a.price)}</span>
                    </label>
                  ))}
                </details>
              </div>
            );
          })}
          {people.length < max
            ? <button onClick={() => { const key = nextKey.current++; setPeople((ps) => [...ps, blank(key)]); setTime(""); }} className="w-full min-h-12 rounded-2xl border-2 border-dashed font-medium" style={{ borderColor: "#D8B4A3", color: "#9B2530" }}>{t.add}</button>
            : <p className="text-sm text-center" style={{ color: C.muted }}>{t.full(max)}</p>}
        </>}

        {step === 1 && <>
          <h2 className="text-2xl font-semibold">{t.when}</h2>
          <p className="text-sm mb-4" style={{ color: C.muted }}>{t.whenSub(people.length)}</p>
          <div className="flex gap-2 overflow-x-auto pb-2 mb-4">
            {days.map((d, i) => {
              const k = ymd(d), on = k === day, loc = lang === "th" ? "th-TH" : "en-GB";
              return (
                <button key={k} type="button" aria-pressed={on} onClick={() => { setDay(k); setTime(""); setError(""); }} className="flex-none w-16 rounded-2xl border-2 py-1.5 text-xs leading-tight"
                  style={on ? { background: C.red, borderColor: C.red, color: "white" } : { background: "white", borderColor: C.line }}>
                  {i === 0 ? t.today : d.toLocaleDateString(loc, { weekday: "short" })}
                  <b className="block text-lg font-semibold">{d.getDate()}</b>
                  {d.toLocaleDateString(loc, { month: "short" })}
                </button>
              );
            })}
          </div>
          {!shown ? <p className="text-sm text-center py-8" style={{ color: C.muted }}>{t.loading}</p>
            : Object.keys(shown.plans).length === 0 ? <p className="text-sm text-center py-8" style={{ color: C.muted }}>{t.none}</p>
            : <TimeSlotPicker slots={shown.slots} taken={new Set(shown.slots.filter((s) => !shown.plans[s]))} selected={time} onSelect={setTime} lang={lang} />}
          {plan && (
            <div className="rounded-2xl p-4 mt-4" style={{ background: C.soft }}>
              <p className="font-semibold mb-1">{dayText}</p>
              {people.map((p, i) => (
                <div key={p.key} className="flex gap-3 py-1 text-[15px]"><b className="font-semibold w-12">{plan[i]}</b><span className="flex-1 min-w-0 truncate">{nameOf(p, i)}</span><span>{service(p)?.duration} {t.min}</span></div>
              ))}
              {people.length > 1 && <p className="text-[13px] mt-1" style={{ color: C.muted }}>{new Set(plan).size > 1 ? t.stagger : t.together}</p>}
            </div>
          )}
        </>}

        {step === 2 && <>
          <h2 className="text-2xl font-semibold">{t.who}</h2>
          <p className="text-sm mb-4" style={{ color: C.muted }}>{t.whoSub}</p>
          <div className={card} style={{ borderColor: C.line }}>
            {me ? <><p className="font-medium">{me.nickname && me.nickname !== me.name ? `${me.nickname} · ${me.name}` : me.name}</p><p className="text-sm" style={{ color: C.muted }}>{me.phone}</p></> : <>
              <label className="block text-sm" style={{ color: "#6F574D" }}>{t.name}<input autoComplete="name" maxLength={60} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} className={input} style={{ borderColor: C.line, color: C.text }} /></label>
              <label className="block text-sm mt-3" style={{ color: "#6F574D" }}>{t.tel}<input type="tel" autoComplete="tel" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} className={input} style={{ borderColor: C.line, color: C.text }} /></label>
            </>}
          </div>
        </>}

        {step === 3 && quote && <>
          <h2 className="text-2xl font-semibold">{t.check}</h2>
          <p className="text-sm mb-4" style={{ color: C.muted }}>{dayText}</p>
          <div className={card} style={{ borderColor: C.line }}>
            {people.map((p, i) => (
              <div key={p.key} className="flex gap-3 py-2 text-[15px]">
                <b className="font-semibold w-12 flex-shrink-0">{quote.people[i].start}</b>
                <div className="flex-1 min-w-0">
                  <p className="break-words"><b className="font-semibold mr-1.5">{nameOf(p, i)}</b>{quote.people[i].member && badge}</p>
                  <p className="text-sm" style={{ color: C.muted }}>{service(p) && label(service(p)!)}</p>
                  {addons.filter((a) => p.addonIds.includes(a.id)).map((a) => <p key={a.id} className="text-sm" style={{ color: C.muted }}>+ {lang === "th" ? a.nameTh : (a.name || a.nameTh)}</p>)}
                </div>
                <b className="font-semibold">{baht(quote.people[i].price)}</b>
              </div>
            ))}
            <div className="flex justify-between border-t mt-2 pt-3 text-lg" style={{ borderColor: C.line }}><span>{t.total(people.length)}</span><b className="font-semibold">{baht(quote.total)}</b></div>
            {quote.saved > 0 && <p className="text-sm mt-1" style={{ color: C.good }}>{t.saved} {baht(quote.saved)}</p>}
            <p className="text-[13px] mt-1" style={{ color: C.muted }}>{t.pay}</p>
          </div>
          <div className={card} style={{ borderColor: C.line }}><p className="text-sm" style={{ color: C.muted }}>{t.booker}</p><p>{myName} {me?.phone ?? form.phone}</p></div>
          <TermsConsentBlock checked={terms} onChange={setTerms} title={t.terms} rules={lang === "th" ? BOOKING_TERMS_TH : BOOKING_TERMS_EN} label={t.agree} />
        </>}

        {step === 4 && (
          <div className="text-center pt-8">
            <DoneIcon className="w-16 mx-auto mb-2 text-[#8B1D24]" />
            <h2 className="text-2xl font-semibold">{t.done(people.length)}</h2>
            <p className="text-sm mt-1 mb-5" style={{ color: C.muted }}>{t.doneSub}</p>
            <div className={`${card} text-left`} style={{ borderColor: C.line }}>
              <p className="font-semibold mb-1">{dayText}</p>
              {people.map((p, i) => <div key={p.key} className="flex gap-3 py-1 text-[15px]"><b className="font-semibold w-12 flex-shrink-0">{quote?.people[i].start}</b><span className="flex-1 min-w-0 break-words">{nameOf(p, i)}</span></div>)}
              <p className="text-sm mt-2" style={{ color: C.muted }}>{branch.name}</p>
            </div>
            <Link href="/my-bookings" className="block w-full py-3 rounded-xl font-medium text-white" style={{ background: C.red }}>{t.manage}</Link>
            <Link href="/" className="block w-full py-3 mt-2 font-medium" style={{ color: "#6F574D" }}>{t.home}</Link>
          </div>
        )}

        {error && <p role="alert" className="text-sm mt-4 rounded-xl px-3 py-2.5" style={{ background: "#FEECEC", color: "#991B1B" }}>{error}</p>}
      </div>

      {liff.isLoggedIn && step < 4 && (
        <div className="fixed bottom-0 inset-x-0 bg-white border-t" style={{ borderColor: C.line, paddingBottom: "env(safe-area-inset-bottom)" }}>
          <div className="max-w-2xl mx-auto px-5 py-3 flex gap-2.5">
            {step > 0 && <button onClick={() => go(step - 1)} disabled={busy} className="px-5 rounded-xl border-[1.5px]" style={{ borderColor: C.line }}>{t.back}</button>}
            <button onClick={() => void next()} disabled={!ready || busy} className="flex-1 min-h-12 rounded-xl font-semibold text-white disabled:opacity-40" style={{ background: C.red }}>
              {step === 0 ? `${t.next}  ${baht(people.reduce((n, p, i) => n + cost(p, i), 0))}` : step === 3 ? (busy ? t.sending : t.confirm(people.length)) : busy ? t.loading : step === 2 ? t.check : t.next}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
