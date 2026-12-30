/**
 * LINE Flex card sent when a customer is given a coupon: what they got, until
 * when, and a button that opens the customer hub (where the coupon waits in
 * "คูปองของฉัน" with the show-to-staff screen). Style mirrors flex/membership.ts.
 */
import type { LineMessage } from "@/lib/line-messaging";
import { couponUntilLabel, couponValueLabel, isNoExpiry } from "@/lib/coupon-rules";

const PRIMARY  = "#8B1D24";
const TEXT     = "#3B2A24";
const MUTED    = "#A08070";
const BG_BEIGE = "#FDF8F3";

const LIFF_ID  = process.env.NEXT_PUBLIC_LIFF_ID;
const APP_HOST = process.env.NEXT_PUBLIC_APP_URL ?? "https://book.err-daysalon.com";
/** Opens the customer hub inside LINE (LIFF), where the coupon wallet is. */
export const COUPON_HUB_URL = LIFF_ID ? `https://liff.line.me/${LIFF_ID}` : APP_HOST;

/**
 * New Year look (red + gold, animated fireworks banner) for coupons sent from
 * 25 Dec to 15 Jan. The banner is an APNG under public/line (LINE plays it
 * when the hero image is marked animated; must stay under 300 KB).
 */
function isNewYearSeason(ymd: string): boolean {
  const md = ymd.slice(5);
  return md >= "12-25" || md <= "01-15";
}

export function buildCouponReceivedFlex(args: {
  name: string;
  discountType: string; discountValue: number; maxDiscountSatang: number | null;
  validFrom: Date; validUntil: Date;
  minSpendSatang: number; categories: string[];
  terms: string | null;
  /** Campaign message (e.g. a personal note on a gift) — shown in its own box. */
  description?: string | null;
}): LineMessage {
  const value = couponValueLabel(args);
  const until = couponUntilLabel(args.validUntil);
  const conds = [
    args.minSpendSatang > 0 ? `ยอดขั้นต่ำ ฿${(args.minSpendSatang / 100).toLocaleString("th-TH")}` : null,
    args.categories.length ? `เฉพาะ ${args.categories.join(", ")}` : null,
  ].filter(Boolean) as string[];
  const termsLines = (args.terms ?? "").split("\n").map(l => l.trim()).filter(Boolean).slice(0, 4);
  const ny = isNewYearSeason(new Date(Date.now() + 7 * 3600_000).toISOString().slice(0, 10));
  const headBg   = ny ? "#80101A" : "#C2410C";
  const headText = ny ? "#FFD678" : "#FFFFFF";
  const accent   = ny ? "#B8860B" : "#C2410C";
  const button   = ny ? "#80101A" : PRIMARY;
  return {
    type: "flex",
    altText: `🎟 คุณได้รับคูปอง ${args.name} (${value})${isNoExpiry(args.validUntil) ? "" : ` ${until}`}`,
    contents: {
      type: "bubble",
      size: "kilo",
      ...(ny ? { hero: {
        type: "image", url: `${APP_HOST}/line/newyear-2027.png`, size: "full",
        aspectRatio: "600:360", aspectMode: "cover", animated: true,
      } } : {}),
      header: {
        type: "box", layout: "vertical", paddingAll: "16px", backgroundColor: headBg,
        contents: [
          { type: "text", text: ny ? "🎉 ของขวัญปีใหม่ถึงแล้ว!" : "🎟 คุณได้รับคูปองแล้ว!", color: headText, weight: "bold", size: "md", wrap: true },
          { type: "text", text: "err·day", color: headText, size: "xs", margin: "xs" },
        ],
      },
      body: {
        type: "box", layout: "vertical", spacing: "sm", paddingAll: "16px", backgroundColor: BG_BEIGE,
        contents: [
          { type: "text", text: args.name, weight: "bold", size: "md", color: TEXT, wrap: true },
          { type: "text", text: value, weight: "bold", size: "xxl", color: accent, wrap: true },
          // A no-expiry coupon says nothing about dates.
          ...(isNoExpiry(args.validUntil) ? [] : [{ type: "text", text: until, size: "sm", color: TEXT, margin: "sm" }]),
          ...(conds.length ? [{ type: "text", text: conds.join(" · "), size: "xs", color: MUTED, wrap: true }] : []),
          ...(args.description?.trim() ? [{
            type: "box", layout: "vertical", margin: "md", paddingAll: "12px", cornerRadius: "8px",
            backgroundColor: "#FFFFFF", borderColor: "#EADBCF", borderWidth: "1px",
            contents: [{ type: "text", text: args.description.trim(), size: "sm", color: TEXT, wrap: true, align: "center" }],
          }] : []),
          { type: "separator", margin: "md", color: "#EADBCF" },
          { type: "text", text: "กดปุ่มด้านล่างเพื่อเปิดแอป แล้วแสดงคูปองให้พนักงานตอนชำระเงินได้เลยค่ะ", size: "xs", color: MUTED, wrap: true, margin: "md" },
          ...(termsLines.length ? [
            { type: "text", text: "เงื่อนไข", size: "xs", weight: "bold", color: TEXT, margin: "md" },
            ...termsLines.map(l => ({ type: "text", text: `• ${l}`, size: "xxs", color: MUTED, wrap: true })),
          ] : []),
        ],
      },
      footer: {
        type: "box", layout: "vertical", spacing: "sm", paddingAll: "16px", backgroundColor: BG_BEIGE,
        contents: [
          { type: "button", style: "primary", color: button, height: "sm", action: { type: "uri", label: "เปิดแอป ดูคูปองของฉัน", uri: COUPON_HUB_URL } },
        ],
      },
    },
  };
}
