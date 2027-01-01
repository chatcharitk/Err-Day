/** Thin line icons for the group booking screens: one weight, one colour (currentColor). */
import type { ReactNode } from "react";

type P = { className?: string };
const svg = (w: number, children: ReactNode) => function LineIcon({ className }: P) {
  return (
    <svg viewBox={`0 0 ${w} 32`} className={className} fill="none" stroke="currentColor" strokeWidth={1.5}
      strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{children}</svg>
  );
};
const person = <><circle cx="16" cy="11" r="5" /><path d="M6 27c0-6 4-9 10-9s10 3 10 9" /></>;

export const PersonIcon = svg(32, person);
export const PeopleIcon = svg(52, <>{person}<g transform="translate(20)">{person}</g></>);
export const GiftPersonIcon = svg(52, <>{person}<path d="M32 14h14v12H32zM30 10h18v4H30zM39 10v16M39 10c-5 0-6-5-3-5 2 0 3 3 3 5 0-2 1-5 3-5 3 0 2 5-3 5" /></>);
export const DoneIcon = svg(32, <><circle cx="16" cy="16" r="12" /><path d="m10.5 16.5 4 4 7.5-8.5" /></>);

/** Round, hollow-headed hair dryer with a slim handle. */
const Dryer = svg(32, <><ellipse cx="15" cy="10" rx="5" ry="7" /><ellipse cx="15" cy="10" rx="2.3" ry="3.6" /><path d="M15 3h6.5c2.8 0 5 3.1 5 7s-2.2 7-5 7H15M18 17v10a2 2 0 0 0 2 2h.5a2 2 0 0 0 2-2V16.9M18 24.5h4.5M7 6.5H4.5M7 10H3M7 13.5H4.5" /></>);
const Bottle = svg(32, <path d="M13 9V4h6v5M10 14a5 5 0 0 1 5-5h2a5 5 0 0 1 5 5v12a2 2 0 0 1-2 2h-8a2 2 0 0 1-2-2zM10 17h12M10 23h12" />);
const Colour = svg(32, <path d="M5 17h15a8 8 0 0 1-15 0zM12 17l10-12 4 3-9 9M19 8.5l4 3M8 28h9" />);
const Lotus = svg(32, <path d="M16 6c4 4 5 8 5 11s-2 7-5 9c-3-2-5-6-5-9s1-7 5-11zM11 15c-3-1-5-1-8-1 0 7 5 12 13 12 8 0 13-5 13-12-3 0-5 0-8 1" />);
const Jar = svg(32, <path d="M8 7h16v5H8zM9 12v13a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V12M9 17h14" />);

const BY_CATEGORY: Record<string, typeof Dryer> = {
  "บริการทั่วไป": Dryer, "PJOLI Treatment": Bottle, "Davines Spa": Lotus,
  "Keratin Treatment": Jar, "ย้อมผม Milbon Ordeve": Colour, "ย้อมผม NIGAO": Colour,
};
export function ServiceIcon({ category, className }: { category: string; className?: string }) {
  const Icon = BY_CATEGORY[category] ?? Bottle;
  return <Icon className={className} />;
}
