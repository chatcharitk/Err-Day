"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Calendar } from "@/components/ui/calendar";
import TimeSlotPicker from "@/components/TimeSlotPicker";
import type { Lang } from "@/components/LanguageProvider";

/** Visits the customer booked for several people or for a friend: move everyone, or cancel someone. */

interface Group {
  id: string; branch: { name: string; phone: string }; date: string;
  people: {
    bookingId: string; name: string; date: string; startTime: string; endTime: string; status: string; price: number;
    service: { name: string; nameTh: string }; addons: { name: string; nameTh: string }[];
  }[];
}

const T = {
  th: { title: "จองให้หลายคน", n: (k: number) => `${k} คน`, move: "ย้ายวันเวลาทั้งกลุ่ม", moveOne: "ย้ายวันเวลา", cancel: "ยกเลิก", cancelAll: "ยกเลิกทุกคน", ask: (w: string) => `ยกเลิกการจองของ ${w}?`, askAll: "ยกเลิกการจองของทุกคน?", keep: "เก็บไว้", yes: "ยืนยันยกเลิก", save: "ย้ายไปเวลานี้", close: "ปิด", loading: "กำลังโหลด...", none: "วันนี้ไม่มีเวลาที่รับได้ครบทุกคน กรุณาเลือกวันอื่น", fail: "เกิดข้อผิดพลาด กรุณาลองใหม่", pending: "รอยืนยัน", confirmed: "ยืนยันแล้ว" },
  en: { title: "Group bookings", n: (k: number) => `${k} ${k === 1 ? "person" : "people"}`, move: "Move everyone", moveOne: "Change date or time", cancel: "Cancel", cancelAll: "Cancel everyone", ask: (w: string) => `Cancel ${w}'s booking?`, askAll: "Cancel everyone's booking?", keep: "Keep", yes: "Confirm cancellation", save: "Move to this time", close: "Close", loading: "Loading...", none: "No time fits everyone on this day. Please try another day.", fail: "Something went wrong. Please try again.", pending: "Pending", confirmed: "Confirmed" },
};
const RED = "#B52F3A", LINE = "#EADDD4", TEXT = "#45352F", MUTED = "#80675C";
const keyOf = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const dayText = (ymd: string, lang: Lang) => new Date(`${ymd}T12:00:00`).toLocaleDateString(lang === "th" ? "th-TH" : "en-GB", { weekday: "long", day: "numeric", month: "long" });

export default function GroupBookings({ token, lang }: { token: string; lang: Lang }) {
  const t = T[lang];
  const [groups, setGroups] = useState<Group[]>([]);
  const [moving, setMoving] = useState<Group | null>(null);
  const [cancelling, setCancelling] = useState<{ group: Group; person: Group["people"][number] | null } | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const working = useRef(false);

  const api = useCallback(async (path: string, init?: RequestInit) => {
    const res = await fetch(`/api/customer/booking-groups${path}`, { ...init, headers: { "Content-Type": "application/json", "x-line-token": token } });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw Object.assign(new Error(data.error), { shown: data.message?.[lang] });
    return data;
  }, [token, lang]);
  const load = useCallback(() => api("").then((d) => setGroups(d.groups ?? [])).catch(() => {}), [api]);
  useEffect(() => { void load(); }, [load]);

  /** Runs one change at a time; a second tap while it runs does nothing. */
  const run = async (path: string, init: RequestInit) => {
    if (working.current) return;
    working.current = true; setBusy(true); setError("");
    try { await api(path, init); setMoving(null); setCancelling(null); await load(); }
    catch (e) { setError((e as { shown?: string }).shown ?? t.fail); }
    finally { working.current = false; setBusy(false); }
  };

  if (groups.length === 0) return null;
  return (
    <section className="mb-8" style={{ color: TEXT }}>
      <h2 className="text-base font-semibold mb-3">{t.title}</h2>
      <div className="space-y-3">
        {groups.map((g) => (
          <div key={g.id} className="rounded-2xl bg-white p-5" style={{ border: `1.5px solid ${LINE}` }}>
            <p className="font-semibold">{dayText(g.date, lang)} · {t.n(g.people.length)}</p>
            <p className="text-sm mb-2" style={{ color: MUTED }}>{g.branch.name}</p>
            {g.people.map((p) => (
              <div key={p.bookingId} className="flex gap-3 py-2 border-t text-sm" style={{ borderColor: "#F1E4DC" }}>
                <b className="font-semibold w-12 flex-shrink-0">{p.startTime}</b>
                <div className="flex-1 min-w-0">
                  <p className="font-medium break-words">{p.name}</p>
                  {p.date !== g.date && <p>{dayText(p.date, lang)}</p>}
                  <p style={{ color: MUTED }}>{[lang === "th" ? p.service.nameTh : (p.service.name || p.service.nameTh), ...p.addons.map((a) => lang === "th" ? a.nameTh : (a.name || a.nameTh))].join(" + ")}</p>
                  <p style={{ color: p.status === "CONFIRMED" ? "#065F46" : "#92400E" }}>{p.status === "CONFIRMED" ? t.confirmed : t.pending} · ฿{(p.price / 100).toLocaleString()}</p>
                </div>
                <button onClick={() => { setError(""); setCancelling({ group: g, person: p }); }} className="self-start min-h-11 px-2" style={{ color: "#B4232A" }}>{t.cancel}</button>
              </div>
            ))}
            <div className="flex gap-2 mt-3">
              <button onClick={() => { setError(""); setMoving(g); }} className="flex-1 py-2.5 rounded-xl text-sm font-medium border-2" style={{ borderColor: RED, color: RED }}>{g.people.length > 1 ? t.move : t.moveOne}</button>
              {g.people.length > 1 && <button onClick={() => { setError(""); setCancelling({ group: g, person: null }); }} className="flex-1 py-2.5 rounded-xl text-sm font-medium border-2" style={{ borderColor: "#FECACA", color: "#B4232A" }}>{t.cancelAll}</button>}
            </div>
          </div>
        ))}
      </div>

      {moving && <MoveSheet key={moving.id} group={moving} api={api} lang={lang} busy={busy} error={error} onClose={() => setMoving(null)}
        onSave={(date, startTime) => void run(`/${moving.id}`, { method: "PATCH", body: JSON.stringify({ date, startTime }) })} />}

      {cancelling && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 px-4" role="dialog" aria-modal="true" onClick={() => !busy && setCancelling(null)}>
          <div className="bg-white rounded-2xl max-w-sm w-full p-6" onClick={(e) => e.stopPropagation()}>
            <h3 className="text-base font-semibold mb-1">{cancelling.person ? t.ask(cancelling.person.name) : t.askAll}</h3>
            <p className="text-sm mb-4" style={{ color: MUTED }}>{dayText(cancelling.group.date, lang)} · {cancelling.group.branch.name}</p>
            {error && <p role="alert" className="text-sm mb-3" style={{ color: "#B4232A" }}>{error}</p>}
            <div className="flex gap-2">
              <button disabled={busy} onClick={() => setCancelling(null)} className="flex-1 py-2.5 rounded-xl text-sm font-medium border-2" style={{ borderColor: "#D8B4A3" }}>{t.keep}</button>
              <button disabled={busy} onClick={() => void run(`/${cancelling.group.id}${cancelling.person ? `?bookingId=${cancelling.person.bookingId}` : ""}`, { method: "DELETE" })} className="flex-1 py-2.5 rounded-xl text-sm font-medium text-white disabled:opacity-50" style={{ background: "#C02626" }}>{t.yes}</button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}

function MoveSheet({ group, api, lang, busy, error, onClose, onSave }: {
  group: Group; api: (path: string) => Promise<{ slots: string[]; plans: Record<string, string[]> }>; lang: Lang; busy: boolean; error: string;
  onClose: () => void; onSave: (date: string, time: string) => void;
}) {
  const t = T[lang];
  const [day, setDay] = useState(group.date);
  const [time, setTime] = useState("");
  const [free, setFree] = useState<{ day: string; slots: string[]; plans: Record<string, string[]>; problem?: string } | null>(null);
  useEffect(() => {
    let on = true;
    api(`/${group.id}?date=${day}`).then((d) => { if (on) setFree({ day, ...d }); })
      .catch((e) => { if (on) setFree({ day, slots: [], plans: {}, problem: (e as { shown?: string }).shown ?? T[lang].fail }); });
    return () => { on = false; };
  }, [api, group.id, day, lang]);
  const shown = free?.day === day ? free : null;
  const today = new Date(); today.setHours(0, 0, 0, 0);

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/40" role="dialog" aria-modal="true" onClick={onClose}>
      <div className="bg-white rounded-t-3xl sm:rounded-2xl max-w-lg w-full max-h-[90vh] overflow-y-auto" onClick={(e) => e.stopPropagation()}>
        <div className="px-6 pt-5">
          <h3 className="text-base font-semibold">{group.people.length > 1 ? t.move : t.moveOne} · {t.n(group.people.length)}</h3>
          <div className="rounded-xl border my-4 flex justify-center" style={{ borderColor: LINE }}>
            <Calendar mode="single" selected={new Date(`${day}T12:00:00`)} defaultMonth={new Date(`${day}T12:00:00`)} disabled={(d) => d < today}
              onSelect={(d) => { if (d) { setDay(keyOf(d)); setTime(""); } }} />
          </div>
          {!shown ? <p className="text-sm text-center py-6" style={{ color: MUTED }}>{t.loading}</p>
            : Object.keys(shown.plans).length === 0 ? <p className="text-sm text-center py-6" style={{ color: MUTED }}>{shown.problem ?? t.none}</p>
            : <TimeSlotPicker slots={shown.slots} taken={new Set(shown.slots.filter((s) => !shown.plans[s]))} selected={time} onSelect={setTime} lang={lang} />}
        </div>
        <div className="sticky bottom-0 bg-white px-6 py-4 mt-4 border-t" style={{ borderColor: "#F1E4DC" }}>
          {error && <p role="alert" className="text-sm mb-2" style={{ color: "#B4232A" }}>{error}</p>}
          <div className="flex gap-2">
            <button onClick={onClose} disabled={busy} className="flex-1 py-3 rounded-xl text-sm font-medium border-2" style={{ borderColor: "#D8B4A3" }}>{t.close}</button>
            <button onClick={() => onSave(day, time)} disabled={busy || !shown?.plans[time]} className="flex-1 py-3 rounded-xl text-sm font-medium text-white disabled:opacity-40" style={{ background: RED }}>{t.save}{time ? ` ${time}` : ""}</button>
          </div>
        </div>
      </div>
    </div>
  );
}
