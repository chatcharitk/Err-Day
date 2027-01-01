import type { LineMessage } from "@/lib/line-messaging";
import { BOOKING_TERMS_REMINDER_TH } from "@/lib/terms";
import { branchMapUrl, MY_BOOKINGS_URL, VARIANTS, type BookingFlexData, type BookingFlexVariant } from "@/lib/flex/booking";

/** One LINE card for the person who booked, listing everyone in the group. */
const PRIMARY = "#8B1D24", TEXT = "#3B2A24", MUTED = "#8A6B5E", BG = "#FDF8F3";

export interface GroupCardPerson { name: string; startTime: string; endTime: string; service: string; addons: string[] }

export function buildGroupFlex(g: {
  bookerName: string; date: Date; branch: BookingFlexData["branch"]; people: GroupCardPerson[];
}, variant: BookingFlexVariant): LineMessage {
  const v = VARIANTS[variant];
  const n = g.people.length;
  const date = g.date.toLocaleDateString("th-TH", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });
  const line = { type: "separator", margin: "md", color: "#EADBCF" };
  const text = (t: string, extra: object = {}) => ({ type: "text", text: t, size: "sm", color: TEXT, wrap: true, ...extra });
  return {
    type: "flex",
    altText: `${v.banner} ${n} คน ${date} ${g.people[0].startTime}`.slice(0, 390),
    contents: {
      type: "bubble", size: "kilo",
      header: {
        type: "box", layout: "vertical", paddingAll: "16px", backgroundColor: v.color,
        contents: [
          { type: "text", text: v.banner, color: "#FFFFFF", weight: "bold", size: "md", wrap: true },
          { type: "text", text: `err·day  ${n} คน`, color: "#FFFFFF", size: "xs", margin: "xs" },
        ],
      },
      body: {
        type: "box", layout: "vertical", spacing: "sm", paddingAll: "16px", backgroundColor: BG,
        contents: [
          text(`สวัสดีค่ะ คุณ${g.bookerName}`, { weight: "bold" }),
          text(v.intro, { size: "xs", color: MUTED }),
          line,
          text(date, { weight: "bold", margin: "md" }),
          ...g.people.map((p) => ({
            type: "box", layout: "horizontal", spacing: "md", margin: "md",
            contents: [
              text(p.startTime, { weight: "bold", flex: 0, color: PRIMARY }),
              {
                type: "box", layout: "vertical", flex: 1,
                contents: [text(p.name, { weight: "bold" }), text([p.service, ...p.addons.map((a) => `+ ${a}`)].join("\n"), { size: "xs", color: MUTED })],
              },
            ],
          })),
          line,
          text(g.branch.name, { margin: "md" }),
          text(g.branch.address, { size: "xxs", color: MUTED }),
          ...(variant === "termsReminder" ? [line, ...BOOKING_TERMS_REMINDER_TH.map((r) => text(r, { size: "xxs", color: MUTED, margin: "md" }))] : []),
        ],
      },
      footer: {
        type: "box", layout: "vertical", spacing: "sm", paddingAll: "16px", backgroundColor: BG,
        contents: [
          { type: "button", style: "primary", color: PRIMARY, height: "sm", action: { type: "uri", label: "แผนที่ร้าน", uri: branchMapUrl(g.branch) } },
          { type: "button", style: "secondary", height: "sm", action: { type: "uri", label: "เปลี่ยน/จัดการนัด", uri: MY_BOOKINGS_URL } },
        ],
      },
    },
  };
}
