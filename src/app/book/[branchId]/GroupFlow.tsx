"use client";

import { readMemberPricing, type MemberPricing } from "@/lib/member-scope";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import type { Branch, ServiceAddon } from "@/generated/prisma/client";
import { useLang } from "@/components/LanguageProvider";
import { useLiff } from "@/hooks/useLiff";
import TermsConsentBlock from "@/components/TermsConsentBlock";
import TimeSlotPicker from "@/components/TimeSlotPicker";
import { BOOKING_TERMS_EN, BOOKING_TERMS_TH } from "@/lib/terms";
import {
  C, CARD, INPUT, INPUT_STYLE, DayStrip, FlowFooter, FlowHeader, MemberBadge, PersonHead, ServicePicker,
  baht, lineLogin, nameOfAddon, nameOfService, priceOn, tilesOf, ymdOf, type BS,
} from "./booking-ui";
import { DoneIcon } from "./group-icons";

/**
 * Booking for several people, or for a friend. The server decides times and
 * prices (/api/bookings/group); what is shown before the last page is a preview.
 */

interface Props {
  branch: Branch; branchServices: BS[]; addons: ServiceAddon[];
  /** false = the booker isn't coming. */
  attending: boolean;
  modeSlot: ReactNode;
}
type Found = { found: boolean; nickname: string | null; member: MemberPricing } | "busy" | { error: string };
interface Person { key: number; phone: string; name: string; autoName: string; tile: string; serviceId: string | null; addonIds: string[] }
interface Quote { people: { start: string; end: string; price: number; saved: number; member: boolean }[]; total: number; saved: number }
interface Me { name: string; nickname: string | null; phone: string }

const digits = (v: string) => v.replace(/\D/g, "").replace(/^66(?=\d{9}$)/, "0");

const T = {
  th: {
    friendHint: "คุณเป็นคนจอง แต่ไม่ได้มาใช้บริการเอง", me: "ฉัน", friend: "เพื่อน", nth: (n: number) => `เพื่อนคนที่ ${n}`,
    remove: "ลบ", meMember: "คุณเป็นสมาชิก ใช้ราคาสมาชิกให้แล้ว", meExceptWash: "คุณมีสิทธิ์ราคาสมาชิก ทำสีและทรีตเมนต์ (ยกเว้นสระไดร์)", phone: "เบอร์โทรเพื่อน", nick: "ชื่อเล่น", nickPh: "ชื่อเล่นเพื่อน",
    lookHint: "ใส่เบอร์แล้วชื่อและราคาสมาชิกจะขึ้นให้เอง", busy: "กำลังค้นหา...", isMember: "พบสมาชิก ใช้ราคาสมาชิกให้แล้ว", isKnown: "พบข้อมูลลูกค้า ใช้ราคาปกติ",
    isNew: "ยังไม่เคยมาที่ร้าน พิมพ์ชื่อเล่นได้เลย", samePhone: "เบอร์นี้ซ้ำกับอีกคน ใช้เบอร์ของแต่ละคน หรือเว้นว่างไว้", shortPhone: "เบอร์ยังไม่ครบ 10 หลัก",
    add: "+ เพิ่มเพื่อนอีกคน", full: (n: number) => `สาขานี้จองพร้อมกันได้ไม่เกิน ${n} คน`,
    min: "นาที",
    when: "เลือกวันและเวลา", whenSub: (n: number) => n > 1 ? `แสดงเฉพาะเวลาที่รับได้ครบ ${n} คน` : "เลือกเวลาที่สะดวก", loading: "กำลังโหลด...", none: "วันนี้ไม่มีเวลาที่รับได้ครบทุกคน กรุณาเลือกวันอื่น",
    together: "เริ่มพร้อมกันทุกคน", stagger: "บางคนเริ่มช้ากว่ากันเล็กน้อย เพื่อให้มีที่ครบทุกคน",
    who: "ข้อมูลผู้จอง", whoSub: "ร้านจะแจ้งทุกอย่างทาง LINE ของคุณ", name: "ชื่อ", tel: "เบอร์โทร",
    check: "ตรวจสอบการจอง", total: (n: number) => `รวม ${n} คน`, saved: "ราคาสมาชิกช่วยประหยัด", pay: "ชำระที่ร้าน จ่ายรวมหรือแยกจ่ายก็ได้", booker: "ผู้จอง",
    terms: "ข้อตกลงการจอง", agree: "ฉันได้อ่านและยอมรับข้อตกลงนี้แทนทุกคนในกลุ่ม", next: "ถัดไป", confirm: (n: number) => `ยืนยันการจอง ${n} คน`, sending: "กำลังจอง...",
    done: (n: number) => `จองเรียบร้อย ${n} คน`, doneSub: "ส่งรายละเอียดทุกคนไปที่ LINE ของคุณแล้ว", manage: "ดูหรือเปลี่ยนการจอง", home: "กลับหน้าแรก",
    login: "เข้าสู่ระบบ LINE เพื่อจองให้หลายคน", loginSub: "ร้านจะส่งรายละเอียดทุกคนไปที่ LINE ของคุณ และคุณย้ายหรือยกเลิกได้เอง", loginBtn: "เข้าสู่ระบบด้วย LINE",
    fail: "เกิดข้อผิดพลาด กรุณาลองใหม่อีกครั้ง",
  },
  en: {
    friendHint: "You're booking, but not coming yourself", me: "Me", friend: "Friend", nth: (n: number) => `Friend ${n}`,
    remove: "Remove", meMember: "You're a member. Member price applied.", meExceptWash: "You have member prices on colour and treatments (not wash & blow-dry).", phone: "Friend's phone", nick: "Nickname", nickPh: "Friend's nickname",
    lookHint: "Enter a number to fill in the name and member price", busy: "Looking up...", isMember: "Member found. Member price applied.", isKnown: "Customer found. Regular price.",
    isNew: "New to the salon. Just type a nickname.", samePhone: "This number is used for someone else here. Use each person's own, or leave it blank.", shortPhone: "The number needs 10 digits",
    add: "+ Add another friend", full: (n: number) => `This branch takes up to ${n} people at once`,
    min: "min",
    when: "Date & time", whenSub: (n: number) => n > 1 ? `Showing times that fit all ${n} people` : "Choose a time", loading: "Loading...", none: "No time fits everyone on this day. Please try another day.",
    together: "Everyone starts together", stagger: "Some people start slightly later so there is room for everyone",
    who: "Your details", whoSub: "We'll send everything to your LINE", name: "Name", tel: "Phone",
    check: "Review booking", total: (n: number) => `Total for ${n}`, saved: "Member prices save you", pay: "Pay at the salon, together or separately", booker: "Booked by",
    terms: "Booking terms", agree: "I have read and accept these terms for everyone in the group", next: "Next", confirm: (n: number) => `Confirm for ${n}`, sending: "Booking...",
    done: (n: number) => `Booked for ${n}`, doneSub: "We've sent everyone's details to your LINE", manage: "View or change booking", home: "Back to home",
    login: "Sign in with LINE to book for others", loginSub: "We'll send everyone's details to your LINE, and you can move or cancel the booking yourself", loginBtn: "Sign in with LINE",
    fail: "Something went wrong. Please try again.",
  },
};

export default function GroupFlow({ branch, branchServices, addons, attending, modeSlot }: Props) {
  const { lang } = useLang();
  const t = T[lang];
  const liff = useLiff();
  const token = liff.accessToken;
  const max = Math.min(4, branch.onlineCap ?? 4);

  const tiles = useMemo(() => tilesOf(branchServices), [branchServices]);
  // Promo add-ons belong to the one-person flow (see GROUP_ADDON on the server).
  const groupAddons = addons.filter((a) => !a.id.startsWith("addon-pjoli-color"));
  const first = tiles.find((x) => !x.sized);
  const nextKey = useRef(2);
  const blank = (key: number): Person => ({ key, phone: "", name: "", autoName: "", tile: first?.id ?? "", serviceId: first?.list[0].serviceId ?? null, addonIds: [] });

  const [step, setStep] = useState(0);
  const [people, setPeople] = useState<Person[]>(() => attending ? [blank(0), blank(1)] : [blank(0)]);
  const [found, setFound] = useState<Record<string, Found>>({});
  const [me, setMe] = useState<Me | null>(null);
  const [form, setForm] = useState({ name: "", phone: "" });
  const [meMember, setMeMember] = useState<MemberPricing>(false);
  const [day, setDay] = useState(() => ymdOf(new Date()));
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
      if (on) setMeMember(readMemberPricing(m?.hasMemberPricing));
    })();
    return () => { on = false; };
  }, [uid, lineName]);

  const isMe = (i: number) => attending && i === 0;
  const myName = me ? (me.nickname || me.name) : form.name.trim();
  const nameOf = (p: Person, i: number) => isMe(i) ? (myName || t.me) : p.name.trim();
  const hit = (p: Person) => { const f = found[digits(p.phone)]; return f && f !== "busy" && "found" in f ? f : null; };
  const isMember = (p: Person, i: number): MemberPricing => isMe(i) ? meMember : hit(p)?.member ?? false;
  const service = (p: Person) => branchServices.find((bs) => bs.serviceId === p.serviceId);
  const cost = (p: Person, i: number) => {
    const bs = service(p);
    return (bs ? priceOn(bs, day, isMember(p, i)) : 0) + addons.filter((a) => p.addonIds.includes(a.id)).reduce((n, a) => n + a.price, 0);
  };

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
    return f.member ? { text: f.member === true ? t.isMember : t.meExceptWash.replace("คุณ", "เพื่อน").replace("You have", "Your friend has"), tone: "good" } : { text: f.found ? t.isKnown : t.isNew, tone: f.found ? "good" : "muted" };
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

  const login = () => lineLogin(liff.login, `/book/${branch.id}?who=${attending ? "group" : "friend"}`);

  const dayText = new Date(`${day}T12:00:00`).toLocaleDateString(lang === "th" ? "th-TH" : "en-GB", { weekday: "long", day: "numeric", month: "long" });


  return (
    <div className="min-h-screen" style={{ backgroundColor: "#FFFAF7", color: C.text }}>
      <FlowHeader branchName={branch.name} step={step} />

      <div className="max-w-2xl mx-auto px-5 pt-5 pb-32">
        {step === 0 && modeSlot}

        {liff.ready && !liff.isLoggedIn && step < 4 && (
          <div className={`${CARD} text-center`} style={{ borderColor: C.line }}>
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
            return (
              <div key={p.key} className={CARD} style={{ borderColor: C.line }}>
                <PersonHead name={mine ? myName : p.name} title={title} index={i} member={!!member}>
                  {people.length > (attending ? 2 : 1) && !mine && (
                    <button onClick={() => { setPeople((ps) => ps.filter((_, k) => k !== i)); setTime(""); }} className="text-sm min-h-11 px-2" style={{ color: C.muted }}>{t.remove}</button>
                  )}
                </PersonHead>

                {mine ? member && <p className="text-sm rounded-xl px-3 py-2 mb-3" style={{ background: C.sand, color: C.good }}>{member === true ? t.meMember : t.meExceptWash}</p> : (
                  <div className="mb-3">
                    <label className="block text-sm" style={{ color: "#6F574D" }}>{t.phone}
                      <input type="tel" inputMode="tel" autoComplete="off" value={p.phone} placeholder="08x-xxx-xxxx" className={INPUT} style={INPUT_STYLE}
                        onChange={(e) => void typePhone(i, e.target.value)} />
                    </label>
                    <p className="text-sm mt-1.5" role="status" style={{ color: note.tone === "good" ? C.good : note.tone === "bad" ? "#B4232A" : C.muted }}>{note.text}</p>
                    <label className="block text-sm mt-3" style={{ color: "#6F574D" }}>{t.nick}
                      <input autoComplete="off" maxLength={40} value={p.name} placeholder={t.nickPh} className={INPUT} style={INPUT_STYLE}
                        onChange={(e) => change(i, { name: e.target.value })} />
                    </label>
                  </div>
                )}

                <ServicePicker tiles={tiles} tile={p.tile} serviceId={p.serviceId} onPick={(tile, serviceId) => changeService(i, { tile, serviceId })}
                  addons={groupAddons} addonIds={p.addonIds} onAddons={(addonIds) => change(i, { addonIds })} member={member} day={day} />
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
          <DayStrip day={day} onPick={(k) => { setDay(k); setTime(""); setError(""); }} />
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
          <div className={CARD} style={{ borderColor: C.line }}>
            {me ? <><p className="font-medium">{me.nickname && me.nickname !== me.name ? `${me.nickname} · ${me.name}` : me.name}</p><p className="text-sm" style={{ color: C.muted }}>{me.phone}</p></> : <>
              <label className="block text-sm" style={{ color: "#6F574D" }}>{t.name}<input autoComplete="name" maxLength={60} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} className={INPUT} style={INPUT_STYLE} /></label>
              <label className="block text-sm mt-3" style={{ color: "#6F574D" }}>{t.tel}<input type="tel" autoComplete="tel" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} className={INPUT} style={INPUT_STYLE} /></label>
            </>}
          </div>
        </>}

        {step === 3 && quote && <>
          <h2 className="text-2xl font-semibold">{t.check}</h2>
          <p className="text-sm mb-4" style={{ color: C.muted }}>{dayText}</p>
          <div className={CARD} style={{ borderColor: C.line }}>
            {people.map((p, i) => (
              <div key={p.key} className="flex gap-3 py-2 text-[15px]">
                <b className="font-semibold w-12 flex-shrink-0">{quote.people[i].start}</b>
                <div className="flex-1 min-w-0">
                  <p className="break-words"><b className="font-semibold mr-1.5">{nameOf(p, i)}</b>{quote.people[i].member && <MemberBadge />}</p>
                  <p className="text-sm" style={{ color: C.muted }}>{service(p) && nameOfService(service(p)!, lang)}</p>
                  {addons.filter((a) => p.addonIds.includes(a.id)).map((a) => <p key={a.id} className="text-sm" style={{ color: C.muted }}>+ {nameOfAddon(a, lang)}</p>)}
                </div>
                <b className="font-semibold">{baht(quote.people[i].price)}</b>
              </div>
            ))}
            <div className="flex justify-between border-t mt-2 pt-3 text-lg" style={{ borderColor: C.line }}><span>{t.total(people.length)}</span><b className="font-semibold">{baht(quote.total)}</b></div>
            {quote.saved > 0 && <p className="text-sm mt-1" style={{ color: C.good }}>{t.saved} {baht(quote.saved)}</p>}
            <p className="text-[13px] mt-1" style={{ color: C.muted }}>{t.pay}</p>
          </div>
          <div className={CARD} style={{ borderColor: C.line }}><p className="text-sm" style={{ color: C.muted }}>{t.booker}</p><p>{myName} {me?.phone ?? form.phone}</p></div>
          <TermsConsentBlock checked={terms} onChange={setTerms} title={t.terms} rules={lang === "th" ? BOOKING_TERMS_TH : BOOKING_TERMS_EN} label={t.agree} />
        </>}

        {step === 4 && (
          <div className="text-center pt-8">
            <DoneIcon className="w-16 mx-auto mb-2 text-[#8B1D24]" />
            <h2 className="text-2xl font-semibold">{t.done(people.length)}</h2>
            <p className="text-sm mt-1 mb-5" style={{ color: C.muted }}>{t.doneSub}</p>
            <div className={`${CARD} text-left`} style={{ borderColor: C.line }}>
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
        <FlowFooter onBack={step > 0 ? () => go(step - 1) : undefined} onNext={() => void next()} disabled={!ready} busy={busy}>
          {step === 0 ? `${t.next}  ${baht(people.reduce((n, p, i) => n + cost(p, i), 0))}` : step === 3 ? (busy ? t.sending : t.confirm(people.length)) : busy ? t.loading : step === 2 ? t.check : t.next}
        </FlowFooter>
      )}
    </div>
  );
}
