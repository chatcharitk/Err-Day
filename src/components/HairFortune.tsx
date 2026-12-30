"use client";

import Image from "next/image";
import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { getLiff } from "@/lib/liff-client";
import { HAIR_FORTUNES, dealFortunes, fortuneById, fortuneDay, luckyNumber, type HairFortune as Fortune } from "@/lib/hair-fortune";
import type { HairFortuneState } from "@/hooks/useHairFortune";
import { useSeasonalTheme } from "@/hooks/useSeasonalTheme";
import { tarotImagePath } from "@/lib/seasonal-theme";
import css from "./HairFortune.module.css";

type Lang = "th" | "en";
const SUSPENSE_MS = 1700;

const UI = {
  th: {
    title: "หมอแมวทายผม", intro: "แม่นไหมไม่รู้ แต่หมอตั้งใจมาก", pick: "เลือกมาหนึ่งใบ ตามเสียงหัวใจ (หรือเสียงท้อง)",
    card: "ไพ่คว่ำใบที่", gazing: ["หมอกำลังเพ่ง...", "เดี๋ยวนะ ขนเข้าตา...", "เห็นแล้ว!"],
    today: "ไพ่วันนี้ของคุณ", album: "จากสมุดสะสม", look: "ลุคเสริมดวง", ban: "หมอแมวสั่งห้าม", lucky: "เลขนำโชค", luckyUse: "ไว้เลือกช่องจอดรถ",
    prescribes: "หมอแมวจ่ายยา", book: "จองคิวเสริมดวง", share: "ส่งให้เพื่อนโดนบ้าง", tomorrow: "ไพ่ใหม่มาหลังเที่ยงคืน หมอขอไปนอนก่อน",
    streak: (n: number) => `มาหาหมอ ${n} วันติด`, albumTitle: "สมุดสะสมไพ่แมว", albumHint: "เปิดวันละใบ สะสมให้ครบ 14 ใบ", albumDone: "ครบ 14 ใบแล้ว! หมอแมวขอยกตำแหน่งผู้ช่วยให้",
    locked: "ยังไม่เจอ", back: "กลับไปไพ่วันนี้", backPick: "กลับไปเลือกไพ่", fun: "คำทำนายเพื่อความบันเทิง หมอแมวไม่มีใบอนุญาต",
    shareText: (f: Fortune) => `🐱 หมอแมวทายผมให้ฉันว่า\n“${f.title.th}”\n\n🚫 ${f.ban.th}\n${f.meters.map((m) => `${m.th} ${m.value}%`).join("\n")}\n\nของเธอได้ใบอะไร เปิดดูเลย 👇`,
  },
  en: {
    title: "Dr. Meow Reads Your Hair", intro: "Accurate? Unclear. But the doctor tries very hard.", pick: "Pick one card. Follow your heart (or stomach).",
    card: "Face-down card", gazing: ["The doctor is gazing...", "Wait, fur in my eye...", "I see it!"],
    today: "Your card today", album: "From your album", look: "Lucky look", ban: "Dr. Meow forbids", lucky: "Lucky number", luckyUse: "for picking a parking spot",
    prescribes: "Dr. Meow prescribes", book: "Book my lucky look", share: "Send one to a friend", tomorrow: "New card after midnight. The doctor needs a nap.",
    streak: (n: number) => `${n} days in a row`, albumTitle: "Cat card album", albumHint: "One card a day. Collect all 14.", albumDone: "All 14 found! You are now Dr. Meow's assistant.",
    locked: "Not found yet", back: "Back to today's card", backPick: "Back to the cards", fun: "Just for fun. Dr. Meow is not licensed.",
    shareText: (f: Fortune) => `🐱 Dr. Meow read my hair:\n“${f.title.en}”\n\n🚫 ${f.ban.en}\n${f.meters.map((m) => `${m.en} ${m.value}%`).join("\n")}\n\nWhich card will you get? 👇`,
  },
} as const;


/** Let the customer choose who to send it to; nothing is sent without that. */
async function shareFortune(text: string) {
  const liffId = process.env.NEXT_PUBLIC_LIFF_ID;
  const link = liffId ? `https://liff.line.me/${liffId}/?tab=tarot` : `${window.location.origin}/?tab=tarot`;
  const message = `${text}\n${link}`;
  const lineShare = `https://line.me/R/share?text=${encodeURIComponent(message)}`;
  const liff = await getLiff().catch(() => null);
  if (liff?.isLoggedIn() && liff.isApiAvailable("shareTargetPicker")) {
    try { await liff.shareTargetPicker([{ type: "text", text: message }]); return; } catch { /* fall through to the share link */ }
  }
  if (liff?.isInClient()) { liff.openWindow({ url: lineShare, external: false }); return; }
  if (navigator.share) {
    try { await navigator.share({ text: message }); return; }
    catch (e) { if (e instanceof DOMException && e.name === "AbortError") return; }
  }
  window.location.href = lineShare;
}

export default function HairFortune({ userId, lang, fortune, onBook }: {
  userId: string; lang: Lang; fortune: HairFortuneState; onBook: () => void;
}) {
  const season = useSeasonalTheme();
  const art = (f: Fortune) => tarotImagePath(f.image, season);
  const t = UI[lang];
  const { today, draws, card, streak, collected, open } = fortune;
  const deal = useMemo(() => dealFortunes(userId, today, draws), [userId, today, draws]);
  const [pending, setPending] = useState<{ id: string; day: string } | null>(null);
  const [line, setLine] = useState(0);
  const [viewing, setViewing] = useState<string | null>(null);
  const [flipped, setFlipped] = useState(false); // opened just now → play the flip
  const [sharing, setSharing] = useState(false);
  const top = useRef<HTMLElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    if (!pending) return;
    const step = SUSPENSE_MS / 3;
    const timers = [
      window.setTimeout(() => setLine(1), step),
      window.setTimeout(() => setLine(2), step * 2),
      window.setTimeout(() => { setFlipped(true); open(pending.id, pending.day); if (pending.day !== fortuneDay()) setViewing(pending.id); setPending(null); setLine(0); }, SUSPENSE_MS),
    ];
    return () => timers.forEach(window.clearTimeout);
  }, [pending, open]);

  const shown = fortuneById(viewing ?? undefined) ?? (pending ? null : card);
  // The tapped card disappears, so hand focus (and the screen reader) to the result.
  const shownId = shown?.id;
  const lastShown = useRef(shownId);
  useEffect(() => {
    if (lastShown.current !== shownId) heading.current?.focus({ preventScroll: true });
    lastShown.current = shownId;
  }, [shownId]);
  const fromAlbum = !!viewing && viewing !== card?.id;

  function view(id: string | null) {
    setFlipped(false);
    setViewing(id);
    top.current?.scrollIntoView({ block: "start" });
  }

  async function share() {
    if (!shown || sharing) return;
    setSharing(true);
    try { await shareFortune(t.shareText(shown)); } finally { setSharing(false); }
  }

  return (
    <section className={`${css.page}${season === "christmas" ? ` ${css.christmas}` : season === "newyear" ? ` ${css.newyear}` : ""}`} ref={top}>
      <header className={css.head}>
        <h1>{t.title}</h1>
        <p>{t.intro}</p>
        {streak > 1 && <span className={css.streak}>🔥 {t.streak(streak)}</span>}
      </header>

      {!shown && (
        <div className={css.table}>
          <p className={css.say} aria-live="polite">{pending ? t.gazing[line] : t.pick}</p>
          <div className={`${css.fan}${pending ? ` ${css.busy}` : ""}`}>
            {deal.map((f, i) => (
              <button key={f.id} type="button" disabled={!!pending} aria-label={`${t.card} ${i + 1}`}
                style={{ "--i": i - 2, "--d": Math.abs(i - 2) } as CSSProperties}
                className={`${css.back}${pending?.id === f.id ? ` ${css.chosen}` : ""}`}
                onClick={() => { setLine(0); setPending({ id: f.id, day: today }); }}>
                <CatFace hat={season === "christmas" ? "santa" : season === "newyear" ? "party" : null} />
              </button>
            ))}
          </div>
          {/* Fetch the picture during the suspense so the flip never shows a blank card. */}
          {pending && <div className={css.preload} aria-hidden="true"><Image src={art(fortuneById(pending.id)!)} alt="" width={210} height={336} loading="eager" /></div>}
        </div>
      )}

      {shown && (
        <article className={css.result}>
          <small className={css.label}>{fromAlbum ? t.album : t.today}</small>
          <div key={shown.id} className={`${css.card}${flipped ? ` ${css.flip}` : ""}`}>
            <Image src={art(shown)} alt={shown.name} width={210} height={336} loading="eager" />
          </div>
          <h2 ref={heading} tabIndex={-1}>{shown.title[lang]}</h2>
          <p className={css.reading}>{shown.reading[lang]}</p>

          <div className={css.meters}>
            {shown.meters.map((m) => (
              <div key={m.th}>
                <span>{m[lang]}</span><b>{m.value}%</b>
                <i><em style={{ width: `${m.value}%` }} /></i>
              </div>
            ))}
          </div>

          <dl className={css.notes}>
            <div><dt>💇‍♀️ {t.look}</dt><dd>{shown.look[lang]}</dd></div>
            <div><dt>🚫 {t.ban}</dt><dd>{shown.ban[lang]}</dd></div>
            {!fromAlbum && <div><dt>🍀 {t.lucky}</dt><dd><b>{luckyNumber(userId, today)}</b> {t.luckyUse}</dd></div>}
          </dl>

          <div className={css.rx}>
            <small>{t.prescribes}</small>
            <strong>{shown.service[lang]}</strong>
            <button type="button" onClick={onBook}>{t.book}</button>
          </div>
          <button type="button" className={css.share} onClick={() => void share()} disabled={sharing}>{t.share}</button>
          {fromAlbum
            ? <button type="button" className={css.link} onClick={() => view(null)}>{card ? t.back : t.backPick}</button>
            : <p className={css.tomorrow}>🌙 {t.tomorrow}</p>}
        </article>
      )}

      <div className={css.album}>
        <div className={css.albumHead}><h2>{t.albumTitle}</h2><b>{collected.size}/{HAIR_FORTUNES.length}</b></div>
        <p>{collected.size === HAIR_FORTUNES.length ? t.albumDone : t.albumHint}</p>
        <div className={css.grid}>
          {HAIR_FORTUNES.map((f) => collected.has(f.id)
            ? <button key={f.id} type="button" disabled={!!pending} aria-label={f.name} aria-pressed={shown?.id === f.id} onClick={() => view(f.id === card?.id ? null : f.id)}><Image src={art(f)} alt="" width={70} height={112} /></button>
            : <span key={f.id} role="img" aria-label={t.locked}>?</span>)}
        </div>
      </div>
      <p className={css.fun}>{t.fun}</p>
    </section>
  );
}

function CatFace({ hat }: { hat: "santa" | "party" | null }) {
  return (
    <svg viewBox="0 0 48 48" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M9 22 10 8l9 6a20 20 0 0 1 10 0l9-6 1 14c1 11-6 18-15 18S8 33 9 22Z" />
      <path d="M16 25c1.5-2 4-2 5.5 0M26.5 25c1.5-2 4-2 5.5 0M22.5 30h3L24 32l-1.5-2ZM24 32c-1 2-3 2-4 1M24 32c1 2 3 2 4 1M5 27l6 1M5 33l6-1M43 27l-6 1M43 33l-6-1" />
      {hat === "party" && <g stroke="none"><path d="M24-5 33 13H15z" fill="#e8505b" /><path d="m20.5 2 9.5 5M17.5 8l8 5" stroke="#ffd97a" strokeWidth="2" /><circle cx="24" cy="-5" r="3.2" fill="#ffd97a" /></g>}
      {hat === "santa" && <g stroke="none"><path d="M13 13C15 3 27-3 38 3c3 2 4 5 4 8l-5-2-2 4z" fill="#d8404b" /><rect x="11" y="10" width="26" height="6" rx="3" fill="#fff" /><circle cx="42" cy="12" r="3.4" fill="#fff" /></g>}
    </svg>
  );
}
