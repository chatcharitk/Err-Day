import { paidPerDay } from "@/lib/payslip-shared";
import { STATUS_META, type TodayStatus } from "@/lib/staff-status";

export const PRIMARY = "#8B1D24", TEXT = "#3B2A24", MUTED = "#765D50", BORDER = "#E8D8CC", SOFT = "#FBF5F0", WARN = "#B42318";

export const baht = (satang: number) => `${satang < 0 ? "-" : ""}฿${(Math.abs(satang) / 100).toLocaleString("th-TH", { maximumFractionDigits: 2 })}`;
export const hrs = (h: number) => (Number.isInteger(h) ? `${h}` : h.toFixed(1));
/** ISO time → Bangkok "HH:mm". */
export const hm = (iso: string | null) => (iso ? new Date(Date.parse(iso) + 7 * 3600000).toISOString().slice(11, 16) : "—");
export const dateTh = (ymd: string, opts: Intl.DateTimeFormatOptions = { weekday: "short", day: "numeric", month: "short" }) =>
  new Date(ymd + "T12:00:00Z").toLocaleDateString("th-TH", { timeZone: "UTC", ...opts });
export const payLabel = (p: { payType: string; baseSatang: number }) =>
  p.baseSatang > 0 ? `${baht(p.baseSatang)}${paidPerDay(p.payType) ? "/วัน" : "/เดือน"}` : "ยังไม่ได้ตั้ง";

export function Avatar({ name, url, size = 44, status }: { name: string; url: string | null; size?: number; status?: TodayStatus }) {
  return (
    <span className="relative inline-flex flex-shrink-0" style={{ width: size, height: size }}>
      {url ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={url} alt="" className="w-full h-full rounded-full object-cover" />
      ) : (
        <span className="w-full h-full rounded-full flex items-center justify-center font-semibold"
          style={{ background: "#F3E3D8", color: PRIMARY, fontSize: size * 0.4 }}>
          {/* skip a leading vowel (เ แ โ ใ ไ) so the initial is a consonant */}
          {name.trim().replace(/^[เแโใไ]/, "").charAt(0)}
        </span>
      )}
      {status && (
        <span className="absolute bottom-0 right-0 rounded-full border-2 border-white"
          style={{ width: size * 0.3, height: size * 0.3, background: STATUS_META[status].dot }} />
      )}
    </span>
  );
}

export function StatusPill({ status }: { status: TodayStatus }) {
  const m = STATUS_META[status];
  return (
    <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium whitespace-nowrap" style={{ background: m.bg, color: m.fg }}>
      <span className="w-1.5 h-1.5 rounded-full" style={{ background: m.dot }} />{m.label}
    </span>
  );
}

export const inputCls = "w-full border rounded-lg px-3 py-2 text-sm bg-white outline-none focus:border-[#8B1D24]";

/** POST/PATCH/… and return the Thai error text, or null when it worked. */
export async function send(url: string, method: string, body?: unknown): Promise<string | null> {
  try {
    const res = await fetch(url, {
      method,
      ...(body === undefined ? {} : { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }),
    });
    if (res.ok) return null;
    const j = await res.json().catch(() => ({}));
    return (j as { error?: string }).error ?? "บันทึกไม่สำเร็จ ลองใหม่อีกครั้ง";
  } catch {
    return "เชื่อมต่อไม่สำเร็จ ลองใหม่อีกครั้ง";
  }
}
