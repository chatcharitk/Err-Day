import type { CSSProperties } from "react";
import type { Lang } from "@/components/LanguageProvider";

/* Decorative-only pieces for the Christmas skin (see seasonal-theme.ts, .theme-christmas in globals.css). */

// [left %, size px, seconds to fall, start offset s] — fixed values so every render matches.
const FLAKES = [
  [6, 4, 9, 1], [15, 6, 12, 7], [26, 3, 8, 4], [37, 5, 11, 9], [48, 4, 10, 2],
  [58, 6, 13, 5], [69, 3, 9, 6], [78, 5, 12, 11], [88, 4, 10, 8], [95, 3, 8, 3],
];

export function Snow() {
  return (
    <span className="xm-snow" aria-hidden="true">
      {FLAKES.map(([left, size, fall, offset]) => (
        <i key={left} style={{ left: `${left}%`, width: size, height: size, animationDuration: `${fall}s`, animationDelay: `-${offset}s` } as CSSProperties} />
      ))}
    </span>
  );
}

const BULBS = ["#ffd76a", "#e8505b", "#fff3cf", "#ffd76a", "#e8505b", "#fff3cf", "#ffd76a", "#e8505b", "#fff3cf"];

/** A string of fairy lights along the top edge of its container. */
export function FairyLights() {
  return (
    <svg className="xm-lights" viewBox="0 0 390 30" aria-hidden="true" preserveAspectRatio="xMidYMin slice">
      <path d="M0 2Q65 26 130 4Q195 26 260 4Q325 26 390 2" fill="none" stroke="#1a5239" strokeWidth="1.5" />
      {BULBS.map((color, i) => {
        // Three swags of three bulbs; the middle bulb of each hangs lowest.
        const x = Math.floor(i / 3) * 130 + 32 + (i % 3) * 33;
        const y = i % 3 === 1 ? 15 : 12;
        return <ellipse key={i} className="xm-bulb" cx={x} cy={y + 5} rx="3.4" ry="5" fill={color} style={{ animationDelay: `${(i % 3) * -0.7}s` }} />;
      })}
    </svg>
  );
}

export function ChristmasTree({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 64 80" aria-hidden="true">
      <path d="M28 66h8v10h-8z" fill="#7a4a24" />
      <path d="M32 12 50 34H42L56 52H46L60 68H4L18 52H8L22 34H14z" fill="#7ccb9c" />
      <path d="M32 12 50 34H42L56 52H46L60 68H32z" fill="#5fb585" />
      <path d="M20 37q12 8 25 1M13 56q18 9 38 0" fill="none" stroke="#ffd76a" strokeWidth="2" strokeLinecap="round" />
      <circle cx="28" cy="30" r="2.6" fill="#e8505b" /><circle cx="38" cy="47" r="2.8" fill="#e8505b" />
      <circle cx="23" cy="49" r="2.6" fill="#fff3cf" /><circle cx="19" cy="64" r="2.8" fill="#e8505b" />
      <circle cx="44" cy="63" r="2.8" fill="#fff3cf" />
      <path d="m32 2 2.6 5.6 6.1.7-4.5 4.2 1.2 6L32 15.500l-5.400 3 1.200-6-4.500-4.200 6.100-.7z" fill="#ffd76a" />
    </svg>
  );
}

/** Festive band for the booking pages, which keep their normal colours. */
export function ChristmasStrip({ lang }: { lang: Lang }) {
  return (
    <div className="xm-strip" role="note">
      <Snow />
      <ChristmasTree className="xm-strip-tree" />
      <span>{lang === "th" ? "สุขสันต์วันคริสต์มาสและปีใหม่จาก err.day" : "Merry Christmas & Happy New Year from err.day"}</span>
      <ChristmasTree className="xm-strip-tree" />
    </div>
  );
}
