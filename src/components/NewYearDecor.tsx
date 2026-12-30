import type { CSSProperties } from "react";
import type { Lang } from "@/components/LanguageProvider";

/* Decorative-only pieces for the New Year skin (see seasonal-theme.ts, .theme-newyear in globals.css). */

const RAYS = Array.from({ length: 12 }, (_, i) => i * 30);

// [left %, top %, size px, colour, start offset s] — fixed values so every render matches.
type Burst = [number, number, number, string, number];
const HEADER_BURSTS: Burst[] = [[37, 42, 44, "#fff3a3", 0], [50, 62, 34, "#ffffff", 1.3], [62, 32, 30, "#ffffff", 2.3]];
const WELCOME_BURSTS: Burst[] = [[64, 24, 62, "#fff3a3", 0.5], [46, 82, 44, "#ffffff", 1.7], [92, 14, 52, "#ffffff", 2.6], [8, 88, 40, "#ffffff", 3.1]];
const STRIP_BURSTS: Burst[] = [[7, 50, 34, "#fff3a3", 0], [20, 40, 24, "#ffffff", 1.6], [80, 60, 24, "#ffffff", 0.8], [93, 50, 34, "#fff3a3", 2.2]];
const BURSTS = { header: HEADER_BURSTS, welcome: WELCOME_BURSTS, strip: STRIP_BURSTS };

/** Fireworks that bloom and fade behind the content of their container. */
export function Fireworks({ scene }: { scene: keyof typeof BURSTS }) {
  return (
    <span className="ny-sky" aria-hidden="true">
      {BURSTS[scene].map(([left, top, size, color, offset]) => (
        <svg key={left} viewBox="-32 -32 64 64" style={{ left: `${left}%`, top: `${top}%`, width: size, height: size, color, animationDelay: `-${offset}s` } as CSSProperties}>
          {RAYS.map((deg, i) => (
            <g key={deg} transform={`rotate(${deg})`}>
              <path d={i % 2 ? "M0-9V-19" : "M0-11V-25"} stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
              <circle cy={i % 2 ? -23 : -29} r="1.6" fill="currentColor" />
            </g>
          ))}
        </svg>
      ))}
    </span>
  );
}

/** The goat of 2027 (ปีมะแม), peeking up in a coral scarf. `head` crops to the face for small sizes. */
export function Goat({ className, head = false }: { className?: string; head?: boolean }) {
  return (
    <svg className={className} viewBox={head ? "2 0 68 60" : "0 0 72 76"} aria-hidden="true">
      <path d="M12 67c0-4 2-6 6-8 4-6 11-8 18-8s14 2 18 8c4 2 6 4 6 8 0 5-10 9-24 9s-24-4-24-9z" fill="#fff" />
      <path d="M29 16C28 6 21 0 12 2c7 3 9 9 9 17zM43 16C44 6 51 0 60 2c-7 3-9 9-9 17z" fill="#f2b33d" />
      <path d="M23 24C16 18 8 19 3 26c6 6 14 7 21 3zM49 24c7-6 15-5 20 2-6 6-14 7-21 3z" fill="#fff" />
      <path d="M21 25.5c-5-3-9-2.5-13 .8 4 2.7 9 2.9 13.5.9zM51 25.5c5-3 9-2.5 13 .8-4 2.7-9 2.9-13.5.9z" fill="#ffb3a7" />
      <path d="M31 50q5 13 10 0z" fill="#f5e6cf" />
      <path d="M36 12c9 0 15 6 15 14 0 7-3 11-5 17-1.5 5.5-5 9-10 9s-8.5-3.5-10-9c-2-6-5-10-5-17 0-8 6-14 15-14z" fill="#fffaf2" />
      <path d="M25 19c-2-5 2-9 6-8 2-4 8-4 10 0 4-1 8 3 6 8-3 2-5 1-6-1-2 3-7 3-10 0-1 2-3 3-6 1z" fill="#fff" stroke="#f0e2cc" strokeWidth=".8" />
      <path d="M26.5 31q2.5-3.5 5 0M40.5 31q2.5-3.5 5 0" fill="none" stroke="#3b2a24" strokeWidth="2" strokeLinecap="round" />
      <circle cx="26.5" cy="37" r="2.6" fill="#ffb3a7" /><circle cx="45.5" cy="37" r="2.6" fill="#ffb3a7" />
      <path d="M33 41h6l-3 3z" fill="#ff7a6b" stroke="#ff7a6b" strokeLinejoin="round" />
      <path d="M36 44.5c-.5 2-3 2.5-4 1M36 44.5c.5 2 3 2.5 4 1" fill="none" stroke="#3b2a24" strokeWidth="1.3" strokeLinecap="round" />
      {!head && <>
        <path d="M19 57q17 9 34 0l2 6q-19 10-38 0z" fill="#ff6b5e" />
        <circle cx="36" cy="66" r="4.5" fill="#ffd34d" /><path d="M36 66v3.5M32 65.5h8" stroke="#b97a12" strokeWidth="1.2" strokeLinecap="round" />
      </>}
    </svg>
  );
}

/** Festive band for the booking pages, which keep their normal colours. */
export function NewYearStrip({ lang }: { lang: Lang }) {
  return (
    <div className="ny-strip" role="note">
      <Fireworks scene="strip" />
      <Goat head className="ny-strip-goat" />
      <span>{lang === "th" ? "สวัสดีปีใหม่ 2570 จาก err.day" : "Happy New Year 2027 from err.day"}</span>
      <Goat head className="ny-strip-goat" />
    </div>
  );
}
