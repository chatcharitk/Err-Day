"use client";

/**
 * Pieces shared by the two booking flows (BookingFlow = one person, GroupFlow =
 * several), so that both look and read the same. Change the look here, once.
 */

import { type MemberPricing } from "@/lib/member-scope";
import type { ReactNode } from "react";
import Link from "next/link";
import { ArrowLeft, Check, ChevronDown, Plus } from "lucide-react";
import type { BranchService, Service, ServiceAddon } from "@/generated/prisma/client";
import { useLang, type Lang } from "@/components/LanguageProvider";
import { HalloweenStrip } from "@/components/HalloweenDecor";
import { addonOfferedOn } from "@/lib/addon-availability";
import { getCurrentOrUpcomingPromotion, resolveServicePrice } from "@/lib/promotions";
import { PersonIcon, ServiceIcon } from "./group-icons";

export type BS = BranchService & { service: Service };

export const C = { red: "#B52F3A", text: "#45352F", muted: "#80675C", line: "#EADDD4", soft: "#FFF1EE", sand: "#FAF3E8", good: "#1F6B3A" };
export const CARD = "bg-white rounded-2xl border p-4 mb-3";
export const INPUT = "w-full mt-1 rounded-xl border-[1.5px] px-3 py-2.5 text-base bg-white outline-none focus-visible:border-[#B52F3A]";
export const INPUT_STYLE = { borderColor: C.line, color: C.text };
const pickStyle = (on: boolean) => ({ borderColor: on ? C.red : C.line, background: on ? C.soft : "white" });
const AVATARS = ["#8B4A45", "#8A7365", "#6E7B6C", "#6F6A7D"];

export const baht = (satang: number) => `฿${(satang / 100).toLocaleString()}`;
export const ymdOf = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
export const nameOfService = (bs: BS, lang: Lang) => lang === "th" ? bs.service.nameTh : (bs.service.name || bs.service.nameTh);
export const nameOfAddon = (a: ServiceAddon, lang: Lang) => lang === "th" ? a.nameTh : (a.name || a.nameTh);

/** Effective member price for a service (null = no member discount configured). */
export const memberRate = (bs: BS) => bs.service.memberPrice && bs.service.memberPrice > 0 ? bs.service.memberPrice
  : bs.service.memberDiscountPercent > 0 ? Math.round(bs.price * (1 - bs.service.memberDiscountPercent / 100)) : null;
/** What the service costs on that day: promotion, then member price, then list price. */
export const priceOn = (bs: BS, ymd: string, isMember: MemberPricing) =>
  resolveServicePrice({ serviceId: bs.serviceId, appointmentDate: ymd, listPrice: bs.price, memberPrice: memberRate(bs), isMember });

/**
 * Bookable categories, in customer-facing display order. This is an ALLOWLIST,
 * not just a sort: it keeps the sale-only SKUs (Membership, แพ็กเกจ — sold at the
 * counter, not chair time) out of the booking flow. A new service group created in
 * the admin stays INVISIBLE to customers until it is added here.
 */
export const CATEGORY_ORDER = ["บริการทั่วไป", "PJOLI Treatment", "Davines Spa", "Keratin Treatment", "ย้อมผม Milbon Ordeve", "ย้อมผม NIGAO"];
/** Same treatment priced by hair length: one tile, then a length choice. */
export const LENGTH_BASED_CATEGORIES = new Set(["Keratin Treatment", "ย้อมผม Milbon Ordeve", "ย้อมผม NIGAO"]);

export interface Tile { id: string; category: string; list: BS[]; sized: boolean }
export const tilesOf = (services: BS[]): Tile[] => CATEGORY_ORDER.flatMap((category): Tile[] => {
  const list = services.filter((bs) => bs.service.category === category).sort((a, b) => a.price - b.price);
  if (list.length === 0) return [];
  return LENGTH_BASED_CATEGORIES.has(category)
    ? [{ id: category, category, list, sized: true }]
    : list.map((bs) => ({ id: bs.serviceId, category, list: [bs], sized: false }));
});

/** "ย้อมสี Milbon Ordeve — ขนาด S (ยาวถึงติ่งหู)" → title, size and note; "เคราติน (S)" likewise. */
function splitSize(name: string) {
  const dash = name.match(/^(.*?)\s*[—–]\s*(?:ขนาด\s*|size\s*)?([^()]+?)\s*(?:\((.+)\))?$/i);
  if (dash) return { title: dash[1], size: dash[2].replace(/\s*size$/i, ""), note: dash[3] ?? "" };
  const tail = name.match(/^(.*?)\s*\(([^()]+)\)$/);
  return tail ? { title: tail[1], size: tail[2], note: "" } : { title: name, size: name, note: "" };
}

const T = {
  th: {
    book: "จองคิว", back: "กลับ", service: "บริการ", member: "สมาชิก", length: "เลือกความยาวผม", addons: "เพิ่มบริการเสริม", min: "นาที",
    lengthNote: (h: number) => `ใช้เวลาประมาณ ${h} ชั่วโมง ราคาอาจเปลี่ยนตามความยาวและสภาพผมจริง ช่างประเมินที่ร้านก่อนเริ่ม`,
    until: "นัดหมายได้ถึง", today: "วันนี้",
  },
  en: {
    book: "Book", back: "Back", service: "Service", member: "Member", length: "Choose hair length", addons: "Add extras", min: "min",
    lengthNote: (h: number) => `Takes about ${h} hours. The price may change with your actual hair length and condition; your stylist will check before starting.`,
    until: "Appointments until", today: "Today",
  },
};
const shortDay = (ymd: string, lang: Lang) => new Date(`${ymd}T12:00:00`).toLocaleDateString(lang === "th" ? "th-TH" : "en-GB", { day: "numeric", month: "short", year: "numeric" });

/** Back link, branch name, language button and the four progress bars. */
export function FlowHeader({ branchName, step }: { branchName: string; step: number }) {
  const { lang, toggle } = useLang();
  const t = T[lang];
  return (
    <>
      <div className="bg-white border-b px-6 py-4" style={{ borderColor: C.line }}>
        <div className="max-w-2xl mx-auto flex items-center gap-3">
          <Link href="/?tab=book" replace aria-label={t.back} style={{ color: "#6F574D" }}><ArrowLeft className="w-5 h-5" /></Link>
          <div className="flex-1 min-w-0">
            <p className="text-xs" style={{ color: C.muted }}>{t.book}</p>
            <h1 className="text-base font-medium">{branchName}</h1>
          </div>
          <button onClick={toggle} className="text-xs font-medium px-3 py-1 rounded-full border-2" style={{ borderColor: "#D8B4A3", color: "#6F574D" }}>{lang === "th" ? "EN" : "TH"}</button>
        </div>
        <div className="max-w-2xl mx-auto flex gap-1.5 mt-3" aria-hidden="true">
          {[0, 1, 2, 3].map((i) => <i key={i} className="flex-1 h-1 rounded-full" style={{ background: i <= step ? C.red : "#F1E4DC" }} />)}
        </div>
      </div>
      <HalloweenStrip />
    </>
  );
}

/** Bar fixed to the bottom: back, and the one thing to press next. */
export function FlowFooter({ onBack, onNext, disabled, busy, children }: {
  onBack?: () => void; onNext: () => void; disabled: boolean; busy?: boolean; children: ReactNode;
}) {
  const { lang } = useLang();
  return (
    <div className="fixed bottom-0 inset-x-0 z-10 bg-white border-t" style={{ borderColor: C.line, paddingBottom: "env(safe-area-inset-bottom)" }}>
      <div className="max-w-2xl mx-auto px-5 py-3 flex gap-2.5">
        {onBack && <button onClick={onBack} disabled={busy} className="px-5 rounded-xl border-[1.5px]" style={{ borderColor: C.line }}>{T[lang].back}</button>}
        <button onClick={onNext} disabled={disabled || busy} className="flex-1 min-h-12 rounded-xl font-semibold text-white disabled:opacity-40" style={{ background: C.red }}>{children}</button>
      </div>
    </div>
  );
}

export function MemberBadge() {
  const { lang } = useLang();
  return <span className="text-xs font-medium rounded-full px-2.5 py-0.5" style={{ background: "#F3E6D3", color: "#6B4A1F" }}>{T[lang].member}</span>;
}

/** Initial in a circle, the person's title, and the member badge. */
export function PersonHead({ name, title, index = 0, member, children }: { name: string; title: string; index?: number; member: boolean; children?: ReactNode }) {
  const initial = [...name.trim().replace(/^[เแโใไ]/, "")][0];
  return (
    <div className="flex items-center gap-2.5 mb-3">
      <span className="w-9 h-9 rounded-full grid place-items-center text-white font-semibold flex-shrink-0" style={{ background: AVATARS[index] }} aria-hidden="true">
        {initial ?? <PersonIcon className="w-6 h-6" />}
      </span>
      <p className="flex-1 font-semibold">{title}</p>
      {member && <MemberBadge />}
      {children}
    </div>
  );
}

/** Service tiles, the length choice for length-priced services, and the add-ons. */
export function ServicePicker({ tiles, tile, serviceId, onPick, addons, addonIds, onAddons, member, day }: {
  tiles: Tile[]; tile: string; serviceId: string | null;
  /** serviceId is null until a length is chosen. */
  onPick: (tile: string, serviceId: string | null) => void;
  addons: ServiceAddon[]; addonIds: string[]; onAddons: (ids: string[]) => void;
  member: MemberPricing; day: string;
}) {
  const { lang } = useLang();
  const t = T[lang];
  const sizes = tiles.find((x) => x.id === tile && x.sized);
  const chosen = tiles.flatMap((x) => x.list).find((bs) => bs.serviceId === serviceId);
  const picked = addons.filter((a) => addonIds.includes(a.id));
  const promo = chosen && getCurrentOrUpcomingPromotion(chosen.serviceId, day);
  const about = chosen && !sizes && [
    lang === "th" ? chosen.service.descriptionTh : (chosen.service.description || chosen.service.descriptionTh),
    `${chosen.duration} ${t.min}`,
    promo && (lang === "th" ? promo.labelTh : promo.labelEn),
    chosen.service.endsOn && `${t.until} ${shortDay(chosen.service.endsOn, lang)}`,
  ].filter(Boolean).join(" · ");
  return (
    <>
      <p className="text-sm mb-1.5" style={{ color: "#6F574D" }}>{t.service}</p>
      <div className="grid grid-cols-2 gap-2">
        {tiles.map((x) => {
          const on = tile === x.id, bs = x.list[0], price = priceOn(bs, day, member), forMembers = priceOn(bs, day, true);
          return (
            <button key={x.id} type="button" aria-pressed={on} className="rounded-2xl border-2 px-2 py-2.5 flex flex-col items-center gap-1 text-[13px] leading-snug" style={pickStyle(on)}
              onClick={() => { if (!on) onPick(x.id, x.sized ? null : bs.serviceId); }}>
              <ServiceIcon category={x.category} className="w-9 h-9" />
              <span>{x.sized ? splitSize(nameOfService(bs, lang)).title : nameOfService(bs, lang)}</span>
              {!x.sized && (
                <span className="mt-auto">
                  <span className="text-[15px] font-semibold">{baht(price)}{price < bs.price && <s className="ml-1 text-xs font-normal" style={{ color: C.muted }}>{baht(bs.price)}</s>}</span>
                  {member !== true && forMembers < price && <span className="block text-xs" style={{ color: C.red }}>{t.member} {baht(forMembers)}</span>}
                </span>
              )}
            </button>
          );
        })}
      </div>
      {about && <p className="text-[13px] mt-2" style={{ color: C.muted }}>{about}</p>}
      {sizes && (
        <div className="rounded-xl p-3 mt-2 space-y-1.5" style={{ background: C.sand }}>
          <p className="text-sm">{t.length}</p>
          {sizes.list.map((bs) => {
            const on = serviceId === bs.serviceId, s = splitSize(nameOfService(bs, lang));
            return (
              <button key={bs.serviceId} type="button" aria-pressed={on} onClick={() => onPick(sizes.id, bs.serviceId)}
                className="w-full min-h-11 rounded-xl border-2 px-3 py-1.5 flex items-center gap-2.5 text-sm text-left" style={pickStyle(on)}>
                <b className="font-semibold min-w-9">{s.size}</b>
                <span className="flex-1" style={{ color: C.muted }}>{s.note}</span>
                <b className="font-semibold">{baht(priceOn(bs, day, member))}</b>
              </button>
            );
          })}
          <p className="text-[13px] pt-1" style={{ color: C.muted }}>{t.lengthNote(Math.round(sizes.list[0].duration / 30) / 2)}</p>
        </div>
      )}
      {addons.length > 0 && (
        <details className="group mt-3 rounded-2xl border-2" style={pickStyle(picked.length > 0)}>
          <summary className="flex items-center gap-3 min-h-16 px-3 py-2.5 cursor-pointer list-none [&::-webkit-details-marker]:hidden">
            <span className="w-10 h-10 rounded-full grid place-items-center text-white flex-shrink-0" style={{ background: C.red }} aria-hidden="true">
              {picked.length > 0 ? <Check className="w-5 h-5" /> : <Plus className="w-5 h-5" />}
            </span>
            <span className="flex-1 min-w-0">
              <b className="block text-base font-semibold">{t.addons}</b>
              <span className="block text-[13px] truncate" style={{ color: C.muted }}>{(picked.length > 0 ? picked : addons).map((a) => nameOfAddon(a, lang)).join(", ")}</span>
            </span>
            {picked.length > 0 && <b className="font-semibold flex-shrink-0">+{baht(picked.reduce((n, a) => n + a.price, 0))}</b>}
            <ChevronDown className="w-5 h-5 flex-shrink-0 transition-transform group-open:rotate-180" style={{ color: C.red }} aria-hidden="true" />
          </summary>
          <div className="px-3 pb-3 space-y-2">
            {addons.map((a) => {
              const on = addonIds.includes(a.id);
              return (
                <label key={a.id} className="flex items-center gap-3 min-h-14 rounded-xl border-2 px-3 py-2 text-[15px] cursor-pointer" style={{ borderColor: on ? C.red : C.line, background: "white" }}>
                  <input type="checkbox" className="w-5 h-5 flex-shrink-0 accent-[#B52F3A]" checked={on}
                    onChange={(e) => onAddons(e.target.checked ? [...addonIds, a.id] : addonIds.filter((x) => x !== a.id))} />
                  <span className="flex-1">{nameOfAddon(a, lang)}{a.availableUntil && <small className="block text-xs" style={{ color: C.muted }}>{t.until} {shortDay(a.availableUntil, lang)}</small>}</span>
                  <b className="font-semibold">+{baht(a.price)}</b>
                </label>
              );
            })}
          </div>
        </details>
      )}
    </>
  );
}

const DAYS_AHEAD = 60;
/** The next 60 days as a strip to swipe; `blocked` days can't be chosen. */
export function DayStrip({ day, onPick, blocked }: { day: string; onPick: (ymd: string) => void; blocked?: (ymd: string) => boolean }) {
  const { lang } = useLang();
  const loc = lang === "th" ? "th-TH" : "en-GB";
  const days = Array.from({ length: DAYS_AHEAD }, (_, i) => { const d = new Date(); d.setHours(12, 0, 0, 0); d.setDate(d.getDate() + i); return d; });
  return (
    <div className="flex gap-2 overflow-x-auto pb-2 mb-4">
      {days.map((d, i) => {
        const k = ymdOf(d), on = k === day;
        return (
          <button key={k} type="button" aria-pressed={on} disabled={blocked?.(k)} onClick={() => onPick(k)} className="flex-none w-16 rounded-2xl border-2 py-1.5 text-xs leading-tight disabled:opacity-35"
            style={on ? { background: C.red, borderColor: C.red, color: "white" } : { background: "white", borderColor: C.line }}>
            {i === 0 ? T[lang].today : d.toLocaleDateString(loc, { weekday: "short" })}
            <b className="block text-lg font-semibold">{d.getDate()}</b>
            {d.toLocaleDateString(loc, { month: "short" })}
          </button>
        );
      })}
    </div>
  );
}

/** Day a limited add-on or service can still be booked on. */
export const offeredOn = (until: string | null | undefined, ymd: string) => addonOfferedOn({ availableUntil: until }, ymd);

/** LINE sign-in that comes back to `path`: the LINE app on phones, LINE's web page on computers. */
export function lineLogin(login: () => void, path: string) {
  if (/Mobi|Android|iPhone|iPad|iPod/i.test(navigator.userAgent)) {
    window.location.href = `https://liff.line.me/${process.env.NEXT_PUBLIC_LIFF_ID ?? ""}${path}`;
  } else {
    window.history.replaceState(null, "", path);
    login();
  }
}
