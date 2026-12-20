import AdminLink from "@/components/admin/AdminLink";
import { notFound, redirect } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { prisma } from "@/lib/prisma";
import { getCurrentAdmin } from "@/lib/admin-auth";
import LiveRefresh from "../LiveRefresh";
import { channelInfo } from "../channel";
import Composer from "./Composer";
import type { BookingAction } from "@/lib/inbox-booking";
import { MENU_IMAGES } from "@/lib/inbox-media";
import { aiDraftsState } from "@/lib/ai-drafts";

export const dynamic = "force-dynamic";
export const metadata = { title: "แชทลูกค้า — err.day" };

const TEXT = "#3B2A24", MUTED = "#A08070", BORDER = "#E8D8CC";

const hhmm = (d: Date) => d.toLocaleTimeString("th-TH", { timeZone: "Asia/Bangkok", hour: "2-digit", minute: "2-digit" });
const day = (d: Date) => d.toLocaleDateString("th-TH", { timeZone: "Asia/Bangkok", weekday: "short", day: "numeric", month: "short" });

export default async function MobileInboxThreadPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!await getCurrentAdmin()) redirect(`/admin/login?next=/admin/m/inbox/${id}`);
  const thread = await prisma.inboxThread.findUnique({
    where: { id },
    include: {
      customer: { select: { id: true, name: true, nickname: true, phone: true } },
      messages: { orderBy: { createdAt: "desc" }, take: 80 },
      drafts: { orderBy: { createdAt: "desc" }, take: 1 },
    },
  });
  if (!thread) notFound();
  if (thread.unread > 0) await prisma.inboxThread.update({ where: { id }, data: { unread: 0 } });

  const messages = [...thread.messages].reverse();
  const { on: aiOn, since } = await aiDraftsState();
  const latest = thread.drafts[0];
  // Off, or written before the last switch → don't show it (keep the card of a booking already made).
  const draft = latest && (latest.bookingId || (aiOn && latest.createdAt >= since)) ? latest : null;
  const ch = channelInfo(thread.channel);
  const isLine = thread.channel === "LINE";
  const name = thread.customer ? (thread.customer.nickname ? `${thread.customer.nickname} · ${thread.customer.name}` : thread.customer.name) : (thread.displayName ?? `ลูกค้า ${ch.label}`);
  const days = messages.map(m => day(m.createdAt));

  return (
    <div className="flex flex-col min-h-screen">
      <LiveRefresh threadId={thread.id} />
      <div className="sticky top-0 z-10 flex items-center gap-2 px-4 py-3 bg-white" style={{ borderBottom: `1px solid ${BORDER}` }}>
        <AdminLink href="/admin/m/inbox" className="p-1" style={{ color: MUTED }}><ArrowLeft size={18} /></AdminLink>
        <div className="flex-1 min-w-0">
          <p className="font-medium truncate" style={{ color: TEXT }}>{name}</p>
          <p className="text-[11px] truncate" style={{ color: MUTED }}>
            {thread.customer ? thread.customer.phone : "ยังไม่ผูกกับลูกค้าในระบบ"} · <span style={{ color: ch.color }}>{ch.label}</span>{thread.displayName ? ` · ${thread.displayName}` : ""}
          </p>
        </div>
        {thread.customer && <AdminLink href={`/admin/m/customers?q=${encodeURIComponent(thread.customer.phone)}`} className="text-xs px-2 py-1 rounded-lg" style={{ border: `1px solid ${BORDER}`, color: TEXT }}>ลูกค้า</AdminLink>}
      </div>

      <div className="flex-1 px-3 py-3 space-y-1.5" style={{ background: "#FBF6F2" }}>
        {messages.map((m, i) => {
          const d = days[i];
          const showDay = i === 0 || d !== days[i - 1];
          const mine = m.direction === "OUT";
          const body = m.kind === "text" ? m.text : m.kind === "sticker" ? "(สติกเกอร์)" : m.kind === "image" ? (mine ? `🖼 ${m.text ?? "รูปภาพ"}` : "(รูปภาพ — ดูใน LINE OA)") : m.kind === "note" ? "✓ ตอบใน LINE OA แล้ว" : "(ข้อความประเภทอื่น)";
          return (
            <div key={m.id}>
              {showDay && <p className="text-center text-[10px] my-2" style={{ color: MUTED }}>{d}</p>}
              <div className={`flex ${mine ? "justify-end" : "justify-start"} items-end gap-1`}>
                {mine && <span className="text-[9px] text-right" style={{ color: MUTED }}>{m.sentBy?.endsWith("(LINE OA)") ? "LINE OA " : m.sentBy === "Meta Business Suite" ? "Meta " : ""}{hhmm(m.createdAt)}</span>}
                {m.mediaUrl ? (
                  <a href={m.mediaUrl} target="_blank" rel="noreferrer" className="max-w-[70%]">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={m.mediaUrl} alt="รูปจากลูกค้า" className="rounded-2xl max-h-64 object-cover" style={{ border: `1px solid ${BORDER}` }} />
                  </a>
                ) : (
                  <p className="max-w-[78%] px-3 py-2 rounded-2xl text-sm whitespace-pre-wrap break-words"
                    style={mine ? { background: "#C7DDF7", color: TEXT } : { background: "white", color: TEXT, border: `1px solid ${BORDER}` }}>
                    {body}
                  </p>
                )}
                {!mine && <span className="text-[9px]" style={{ color: MUTED }}>{hhmm(m.createdAt)}</span>}
              </div>
            </div>
          );
        })}
        <p className="text-center text-[10px] pt-2" style={{ color: MUTED }}>{isLine
          ? "ข้อความที่ตอบใน LINE OA Manager โดยตรงจะไม่แสดงที่นี่ · ข้อความที่ส่งจากหน้านี้จะขึ้นใน LINE OA ด้วย"
          : "ข้อความที่ตอบใน Meta Business Suite / แอป Instagram จะขึ้นที่นี่ด้วย · ตอบได้ภายใน 24 ชม. หลังลูกค้าทักล่าสุด"}</p>
      </div>

      <div className="sticky bottom-0 bg-white px-3 py-3" style={{ borderTop: `1px solid ${BORDER}` }}>
        <Composer aiOn={aiOn} threadId={thread.id} customerName={name} channel={thread.channel} draft={draft && {
          id: draft.id, status: draft.status, note: draft.note, error: draft.error,
          bubbles: Array.isArray(draft.bubbles) ? (draft.bubbles as string[]) : [],
          booking: (draft.booking as unknown as BookingAction | null) ?? null, bookingId: draft.bookingId,
          images: (Array.isArray(draft.images) ? (draft.images as string[]) : [])
            .map(k => MENU_IMAGES.find(m => m.key === k)).filter(m => !!m)
            .map(m => ({ key: m.key, title: m.title, preview: `/line/menu/${m.key}-preview.jpg` })),
        }} />
      </div>
    </div>
  );
}
