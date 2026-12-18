/**
 * "Call the salon" card: one call button per branch, sent when a customer taps
 * ติดต่อเรา on the LINE rich menu (the button sends CONTACT_KEYWORD as text).
 * Numbers come from the branch settings; a branch without one is left out.
 */
import type { LineMessage } from "@/lib/line-messaging";

const CONTACT_KEYWORD = "โทรหาร้าน";

export function isContactKeyword(text: string): boolean {
  return text.trim() === CONTACT_KEYWORD;
}

/** 0962121465 → 096-212-1465, 021234567 → 02-123-4567; anything else unchanged. */
function displayPhone(digits: string): string {
  if (/^0\d{9}$/.test(digits)) return `${digits.slice(0, 3)}-${digits.slice(3, 6)}-${digits.slice(6)}`;
  if (/^02\d{7}$/.test(digits)) return `02-${digits.slice(2, 5)}-${digits.slice(5)}`;
  return digits;
}

export function buildContactFlex(branches: Array<{ name: string; phone: string }>): LineMessage {
  const callable = branches
    .map((b) => ({ name: b.name.replace(/^err\.day\s*/i, ""), phone: b.phone.replace(/[^\d+]/g, "") }))
    .filter((b) => b.phone);

  if (!callable.length) {
    return { type: "text", text: "พิมพ์ข้อความในแชตนี้ได้เลยค่ะ ทีมงานจะรีบตอบกลับ" };
  }

  return {
    type: "flex",
    altText: "เลือกสาขาที่ต้องการโทร",
    contents: {
      type: "bubble",
      body: {
        type: "box", layout: "vertical", paddingAll: "20px", spacing: "lg", backgroundColor: "#FFFAF5",
        contents: [
          { type: "text", text: "โทรหาสาขาไหนดีคะ", weight: "bold", size: "lg", color: "#8B1D24", wrap: true },
          ...callable.map((b) => ({
            type: "box", layout: "horizontal", alignItems: "center", spacing: "md",
            paddingAll: "14px", cornerRadius: "14px", backgroundColor: "#FFFFFF", borderWidth: "1px", borderColor: "#EADDD4",
            action: { type: "uri", label: `โทร ${b.name}`.slice(0, 20), uri: `tel:${b.phone}` },
            contents: [
              { type: "box", layout: "vertical", flex: 1, contents: [
                { type: "text", text: b.name, weight: "bold", size: "md", color: "#45352F", wrap: true },
                { type: "text", text: displayPhone(b.phone), size: "sm", color: "#705A4E", margin: "xs" },
              ] },
              { type: "box", layout: "vertical", flex: 0, paddingAll: "10px", paddingStart: "18px", paddingEnd: "18px", cornerRadius: "20px", backgroundColor: "#B52F3A", contents: [
                { type: "text", text: "โทร", size: "sm", weight: "bold", color: "#FFFFFF", align: "center" },
              ] },
            ],
          })),
          { type: "text", text: "หรือพิมพ์ข้อความในแชตนี้ได้เลยค่ะ", size: "xs", color: "#705A4E", wrap: true, align: "center" },
        ],
      },
    },
  } as LineMessage;
}
