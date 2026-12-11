"use client";

import { useState, useMemo, useEffect, useRef } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { createPortal } from "react-dom";
import Link from "next/link";
import {
  UserPlus, Pencil, Search, ChevronDown, X, Save, Phone, Mail, Calendar,
  User as UserIcon, CreditCard, Clock, MapPin, Plus, Zap, Trash2,
  Receipt, Info, Link2,
} from "lucide-react";
import LineLinkButton from "@/components/LineLinkButton";
import { customerLabel } from "@/lib/customer-name";
import { isNoExpiryDate } from "@/lib/voucher-skus";
import { matchesCustomer } from "@/lib/customer-search";

// ─── Types ────────────────────────────────────────────────────────────────────

interface MembershipInfo {
  label:             string;
  points:            number;
  activatedAt:       string;
  expiresAt:         string | null;
  usagesUsed:        number;
  usagesAllowed:     number;
  pendingActivation?: boolean;
}

interface PackageInfo {
  id:                string;
  sku:               string;
  nameTh:            string;
  startedAt:         string;
  expiresAt:         string;
  usagesUsed:        number;
  usageLimit:        number;
  usagesLeft:        number | null;
  pendingActivation?: boolean;
  paidAmount?:       number;
}

interface MembershipCycleInfo {
  id:            string;
  startedAt:     string;
  endedAt:       string;
  closedAt:      string | null;
  paidAmount:    number;
  paymentMethod: string | null;
  bookingsUsed:  number;
  notes:         string | null;
}

interface Customer {
  id:          string;
  name:        string;
  nickname:    string | null;
  phone:       string;
  email:       string | null;
  gender:      string | null;
  dateOfBirth: string | null;
  pictureUrl:  string | null;
  lineUserId:  string | null;
  createdAt:   string;
  membership: MembershipInfo | null;
  membershipCycles?: MembershipCycleInfo[];
  packages?:  PackageInfo[];
  _count:     { bookings: number };
}

interface BookingRecord {
  id:        string;
  date:      string;
  startTime: string;
  endTime:   string;
  status:    string;
  totalPrice: number;
  branch:    { name: string };
  service:   { name: string; nameTh: string };
  staff:     { name: string } | null;
}

interface Props {
  customers: Customer[];
}

// ─── Styling constants ────────────────────────────────────────────────────────

const PRIMARY = "#8B1D24";
const BORDER  = "#E8D8CC";
const TEXT    = "#3B2A24";
const MUTED   = "#A08070";
const BG      = "#FDF7F2";

const STATUS_STYLE: Record<string, { bg: string; color: string }> = {
  PENDING:   { bg: "#FFF8E8", color: "#B45309" },
  CONFIRMED: { bg: "#ECFDF5", color: "#065F46" },
  COMPLETED: { bg: "#F0F4FF", color: "#1D4ED8" },
  CANCELLED: { bg: "#FEF2F2", color: "#991B1B" },
  NO_SHOW:   { bg: "#F5F3FF", color: "#6D28D9" },
};
const STATUS_LABEL: Record<string, string> = {
  PENDING: "รอยืนยัน", CONFIRMED: "ยืนยันแล้ว",
  COMPLETED: "เสร็จสิ้น", CANCELLED: "ยกเลิก", NO_SHOW: "ไม่มา",
};

const GENDER_LABEL: Record<string, string> = {
  MALE:   "ชาย",
  FEMALE: "หญิง",
  OTHER:  "อื่นๆ",
};

function fmt(satang: number) {
  return `฿${(satang / 100).toLocaleString("th-TH")}`;
}

function fmtDateTime(iso: string): string {
  const d    = new Date(iso);
  const date = d.toLocaleDateString("th-TH", { timeZone: "Asia/Bangkok", day: "numeric", month: "short", year: "numeric" });
  const time = d.toLocaleTimeString("th-TH", { timeZone: "Asia/Bangkok", hour: "2-digit", minute: "2-digit", hour12: false });
  return `${date} · ${time}`;
}

function fmtDateOnly(iso: string): string {
  return new Date(iso).toLocaleDateString("th-TH", { timeZone: "Asia/Bangkok", day: "numeric", month: "short", year: "numeric" });
}

function paymentMethodLabel(method: string | null): string {
  switch (method) {
    case "POS":       return "ขายผ่าน POS";
    case "PromptPay": return "PromptPay";
    case "Manual":    return "บันทึกด้วยตนเอง";
    default:          return method ?? "—";
  }
}

function avatarBg(name: string) {
  const palette = ["#F0E4D8","#E4EEF0","#EAE4F0","#E4F0E9","#F0EAE4"];
  let h = 0;
  for (let i = 0; i < name.length; i++) h = (h * 31 + name.charCodeAt(i)) & 0xffffffff;
  return palette[Math.abs(h) % palette.length];
}

// ─── Portal ───────────────────────────────────────────────────────────────────

function Modal({ children }: { children: React.ReactNode }) {
  const [mounted, setMounted] = useState(false);
  useEffect(() => { setMounted(true); }, []);
  if (!mounted) return null;
  return createPortal(children, document.body);
}

// ─── Customer Avatar ──────────────────────────────────────────────────────────

function Avatar({ customer, size = 40 }: { customer: { name: string; pictureUrl: string | null }; size?: number }) {
  const bg = avatarBg(customer.name);
  if (customer.pictureUrl) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={customer.pictureUrl}
        alt={customer.name}
        className="rounded-full object-cover flex-shrink-0"
        style={{ width: size, height: size }}
      />
    );
  }
  return (
    <div
      className="rounded-full flex items-center justify-center font-semibold flex-shrink-0"
      style={{
        width: size,
        height: size,
        background: bg,
        color: "#6B5245",
        fontSize: size * 0.4,
      }}
    >
      {customer.name[0]?.toUpperCase()}
    </div>
  );
}

// ─── Quick add customer modal (only for "+ เพิ่มลูกค้า" — minimal form) ────────

function AddCustomerModal({ onClose, onSaved }: {
  onClose: () => void;
  onSaved: (c: Customer) => void;
}) {
  const [name,     setName]     = useState("");
  const [nickname, setNickname] = useState("");
  const [phone,    setPhone]    = useState("");
  const [email,    setEmail]    = useState("");
  const [gender,   setGender]   = useState("");
  const [dateOfBirth, setDateOfBirth] = useState("");
  const [saving,   setSaving]   = useState(false);
  const [error,    setError]    = useState("");

  async function handleSave() {
    if (!name.trim())  { setError("กรุณากรอกชื่อ"); return; }
    if (!phone.trim()) { setError("กรุณากรอกเบอร์โทร"); return; }
    setSaving(true);
    setError("");
    try {
      const res = await fetch("/api/admin/customers", {
        method:  "POST",
        headers: { "Content-Type": "application/json" },
        body:    JSON.stringify({
          name:        name.trim(),
          nickname:    nickname.trim() || null,
          phone:       phone.trim(),
          email:       email.trim() || null,
          gender:      gender || null,
          dateOfBirth: dateOfBirth || null,
        }),
      });
      if (!res.ok) throw new Error((await res.json()).error ?? "เกิดข้อผิดพลาด");
      onSaved(await res.json());
      onClose();
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "เกิดข้อผิดพลาด");
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal>
      <div
        className="fixed inset-0 flex items-center justify-center p-4"
        style={{ background: "rgba(0,0,0,0.45)", zIndex: 99999 }}
        onClick={e => { if (e.target === e.currentTarget) onClose(); }}
      >
        <div className="w-full max-w-sm rounded-2xl shadow-2xl overflow-hidden flex flex-col" style={{ background: "white" }}>
          <div className="flex items-center justify-between px-6 py-4 border-b" style={{ borderColor: BORDER }}>
            <h2 className="font-semibold text-sm" style={{ color: TEXT }}>เพิ่มลูกค้าใหม่</h2>
            <button onClick={onClose} className="p-1 rounded-lg hover:bg-gray-100">
              <X size={17} color={MUTED} />
            </button>
          </div>

          <div className="px-6 py-5 space-y-4">
            <div>
              <label className="block text-xs mb-1 font-medium" style={{ color: MUTED }}>ชื่อจริง นามสกุล * <span style={{ fontWeight: 400 }}>(ไม่ต้องใส่ชื่อเล่น)</span></label>
              <input
                autoFocus value={name}
                onChange={e => setName(e.target.value)}
                placeholder="เช่น สมชาย ใจดี"
                className="w-full px-3 py-2 text-sm rounded-xl border"
                style={{ borderColor: BORDER, color: TEXT }}
              />
            </div>
            <div>
              <label className="block text-xs mb-1 font-medium" style={{ color: MUTED }}>ชื่อเล่น <span style={{ fontWeight: 400 }}>(เฉพาะชื่อเล่น เช่น บิว)</span></label>
              <input
                value={nickname}
                onChange={e => setNickname(e.target.value)}
                placeholder="เช่น แอม, บิ๊ก, นุ้ย"
                className="w-full px-3 py-2 text-sm rounded-xl border"
                style={{ borderColor: BORDER, color: TEXT }}
              />
            </div>
            <div>
              <label className="block text-xs mb-1 font-medium" style={{ color: MUTED }}>เบอร์โทรศัพท์ *</label>
              <input
                value={phone} type="tel"
                onChange={e => setPhone(e.target.value)}
                placeholder="0812345678"
                className="w-full px-3 py-2 text-sm rounded-xl border"
                style={{ borderColor: BORDER, color: TEXT }}
              />
            </div>
            <div>
              <label className="block text-xs mb-1 font-medium" style={{ color: MUTED }}>อีเมล (ไม่บังคับ)</label>
              <input
                value={email} type="email"
                onChange={e => setEmail(e.target.value)}
                placeholder="example@email.com"
                className="w-full px-3 py-2 text-sm rounded-xl border"
                style={{ borderColor: BORDER, color: TEXT }}
              />
            </div>
            <div>
              <label className="block text-xs mb-1 font-medium" style={{ color: MUTED }}>วันเกิด (ไม่บังคับ)</label>
              <input
                value={dateOfBirth} type="date"
                onChange={e => setDateOfBirth(e.target.value)}
                className="w-full px-3 py-2 text-sm rounded-xl border bg-white"
                style={{ borderColor: BORDER, color: dateOfBirth ? TEXT : MUTED }}
              />
            </div>
            <div>
              <label className="block text-xs mb-1 font-medium" style={{ color: MUTED }}>เพศ (ไม่บังคับ)</label>
              <div className="grid grid-cols-3 gap-2">
                {["MALE","FEMALE","OTHER"].map(g => (
                  <button
                    key={g} type="button"
                    onClick={() => setGender(gender === g ? "" : g)}
                    className="px-3 py-2 text-sm rounded-xl border font-medium"
                    style={
                      gender === g
                        ? { background: PRIMARY, color: "white", borderColor: PRIMARY }
                        : { background: "white", color: MUTED, borderColor: BORDER }
                    }
                  >
                    {GENDER_LABEL[g]}
                  </button>
                ))}
              </div>
            </div>
            {error && <p className="text-sm text-red-600">{error}</p>}
          </div>

          <div className="px-6 py-4 border-t flex justify-end gap-3" style={{ borderColor: BORDER }}>
            <button
              onClick={onClose}
              className="px-4 py-2 text-sm rounded-xl border font-medium"
              style={{ borderColor: BORDER, color: MUTED }}
            >ยกเลิก</button>
            <button
              onClick={handleSave} disabled={saving}
              className="flex items-center gap-2 px-5 py-2 text-sm rounded-xl font-medium text-white"
              style={{ background: saving ? MUTED : PRIMARY }}
            >
              <Save size={14} />
              {saving ? "กำลังบันทึก..." : "บันทึก"}
            </button>
          </div>
        </div>
      </div>
    </Modal>
  );
}

// ─── Membership section (used inside CustomerDetailModal) ─────────────────────

function MembershipSection({
  customer,
  onUpdated,
}: {
  customer: Customer;
  onUpdated: (c: Customer) => void;
}) {
  const m = customer.membership;

  // View vs edit state
  const [editing,           setEditing]           = useState(false);
  const [activatedAt,       setActivatedAt]       = useState(m?.activatedAt ? m.activatedAt.slice(0, 10) : "");
  const [expiresAt,         setExpiresAt]         = useState(m?.expiresAt ? m.expiresAt.slice(0, 10) : "");
  const [noExpiry,          setNoExpiry]          = useState(!m?.expiresAt);
  const [usagesAllowed,     setUsagesAllowed]     = useState(m?.usagesAllowed ?? 0);
  const [pendingActivation, setPendingActivation] = useState(!!m?.pendingActivation);
  const [saving,            setSaving]            = useState(false);
  const [error,             setError]             = useState("");

  // Reset form whenever a different customer opens
  useEffect(() => {
    setActivatedAt(m?.activatedAt ? m.activatedAt.slice(0, 10) : "");
    setExpiresAt(m?.expiresAt ? m.expiresAt.slice(0, 10) : "");
    setNoExpiry(!m?.expiresAt);
    setUsagesAllowed(m?.usagesAllowed ?? 0);
    setPendingActivation(!!m?.pendingActivation);
    setEditing(false);
    setError("");
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [customer.id]);

  async function refetch() {
    const res = await fetch(`/api/admin/customers/${customer.id}`);
    if (res.ok) onUpdated(await res.json());
  }

  async function handleRegister() {
    setSaving(true);
    setError("");
    try {
      const payload = {
        activatedAt:  activatedAt || new Date().toISOString().slice(0, 10),
        expiresAt:    noExpiry ? null : (expiresAt || null),
        usagesAllowed,
        pendingActivation,
      };
      const res = await fetch(`/api/admin/customers/${customer.id}/membership`, {
        method:  "POST",
        headers: { "Content-Type": "application/json" },
        body:    JSON.stringify(payload),
      });
      if (!res.ok) throw new Error((await res.json()).error ?? "เกิดข้อผิดพลาด");
      await refetch();
      setEditing(false);
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "เกิดข้อผิดพลาด");
    } finally {
      setSaving(false);
    }
  }

  async function handleSaveEdit() {
    setSaving(true);
    setError("");
    try {
      const res = await fetch(`/api/admin/customers/${customer.id}/membership`, {
        method:  "PATCH",
        headers: { "Content-Type": "application/json" },
        body:    JSON.stringify({
          activatedAt:  activatedAt || null,
          expiresAt:    noExpiry ? null : (expiresAt || null),
          usagesAllowed,
          pendingActivation,
        }),
      });
      if (!res.ok) throw new Error((await res.json()).error ?? "เกิดข้อผิดพลาด");
      await refetch();
      setEditing(false);
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "เกิดข้อผิดพลาด");
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete() {
    if (!confirm("ต้องการยกเลิกสมาชิกใช่ไหม?")) return;
    await fetch(`/api/admin/customers/${customer.id}/membership`, { method: "DELETE" });
    await refetch();
  }

  // Derived status — expiry is inclusive: expired only when expiresAt is before today (UTC)
  const today = new Date(); today.setUTCHours(0, 0, 0, 0);
  const isPending = !!m?.pendingActivation;
  const isExpired = !isPending && m?.expiresAt ? new Date(m.expiresAt) < today : false;
  const isUsagesExhausted = (m?.usagesAllowed ?? 0) > 0 && m ? m.usagesUsed >= m.usagesAllowed : false;
  const isActive = !!m && !isPending && !isExpired && !isUsagesExhausted;
  // A prepaid period waiting to be activated (paid at POS, window not set yet).
  const heldCycle = (customer.membershipCycles ?? []).find(cy => !cy.closedAt && cy.startedAt === cy.endedAt) ?? null;
  const heldStart = isActive && m?.expiresAt ? new Date(new Date(m.expiresAt).getTime() + 86400000) : null;

  async function handleActivateNow() {
    if (!m) return;
    if (heldStart && !confirm(`รอบปัจจุบันยังใช้ได้ถึง ${expiresLabel} — เปิดใช้รอบที่จ่ายไว้ให้เริ่ม ${heldStart.toLocaleDateString("th-TH", { day: "numeric", month: "short", year: "numeric" })} เลยไหม?`)) return;
    setSaving(true);
    setError("");
    try {
      // `activate` starts a fresh 30-day window today and fixes the held
      // prepayment cycle's window (see activateHeldMembership).
      const res = await fetch(`/api/admin/customers/${customer.id}/membership`, {
        method:  "PATCH",
        headers: { "Content-Type": "application/json" },
        body:    JSON.stringify({ activate: true }),
      });
      if (!res.ok) throw new Error((await res.json()).error ?? "เปิดใช้งานไม่สำเร็จ");
      await refetch();
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "เกิดข้อผิดพลาด");
    } finally {
      setSaving(false);
    }
  }

  const expiresLabel = m?.expiresAt
    ? new Date(m.expiresAt).toLocaleDateString("th-TH", { day: "numeric", month: "short", year: "numeric" })
    : "ไม่หมดอายุ";

  const activeColor = isActive ? PRIMARY : "#EF4444";

  return (
    <section>
      <div className="flex items-center justify-between mb-3">
        <h3 className="text-xs font-semibold uppercase tracking-widest" style={{ color: PRIMARY }}>
          สถานะสมาชิก
        </h3>
        {m ? (
          <div className="flex gap-1">
            <button
              onClick={() => { setEditing(v => !v); setError(""); }}
              className="flex items-center gap-1 px-2 py-1 rounded-lg text-xs font-medium"
              style={{ color: "#2563EB", background: "#EFF6FF", border: "1px solid #BFDBFE" }}
            >
              <Pencil size={11} /> {editing ? "ยกเลิก" : "แก้ไข"}
            </button>
            <button onClick={handleDelete} className="p-1 rounded-lg hover:bg-red-50" title="ยกเลิกสมาชิก">
              <Trash2 size={13} color="#EF4444" />
            </button>
          </div>
        ) : !editing ? (
          <button
            onClick={() => setEditing(true)}
            className="flex items-center gap-1 px-2 py-1 rounded-lg text-xs font-medium text-white"
            style={{ background: PRIMARY }}
          >
            <Plus size={11} /> ลงทะเบียนสมาชิก
          </button>
        ) : null}
      </div>

      {/* ── Current membership card (view mode) ── */}
      {m && !editing && (
        <div
          className="rounded-xl border p-4"
          style={{
            borderColor: activeColor + "44",
            background:  activeColor + "10",
          }}
        >
          <div className="flex items-center gap-3 mb-3">
            <CreditCard size={16} style={{ color: activeColor }} />
            <span className="font-semibold text-sm" style={{ color: activeColor }}>
              {m.label}
            </span>
            <span
              className="text-xs px-2 py-0.5 rounded-full font-medium ml-auto"
              style={
                isPending
                  ? { background: "#FFF8E8", color: "#B45309" }
                  : isActive
                  ? { background: "#ECFDF5", color: "#065F46" }
                  : { background: "#FEF2F2", color: "#991B1B" }
              }
            >
              {isPending ? "รอเปิดใช้งาน" : isExpired ? "หมดอายุ" : isUsagesExhausted ? "ใช้ครบแล้ว" : "ใช้งานได้"}
            </span>
          </div>
          <div className="grid grid-cols-2 gap-x-4 gap-y-1.5 text-xs" style={{ color: MUTED }}>
            <span className="flex items-center gap-1.5">
              <Calendar size={11} />
              <span>เริ่ม</span>
              <strong style={{ color: TEXT }}>
                {new Date(m.activatedAt).toLocaleDateString("th-TH", { day: "numeric", month: "short", year: "numeric" })}
              </strong>
            </span>
            <span className="flex items-center gap-1.5">
              <Clock size={11} />
              <span>หมดอายุ</span>
              <strong style={{ color: isExpired ? "#EF4444" : TEXT }}>{expiresLabel}</strong>
            </span>
            <span className="flex items-center gap-1.5">
              <UserIcon size={11} />
              ใช้แล้ว {m.usagesUsed}
              {m.usagesAllowed > 0 ? ` / ${m.usagesAllowed} ครั้ง` : " ครั้ง (ไม่จำกัด)"}
            </span>
            <span className="flex items-center gap-1.5">
              <CreditCard size={11} />
              {m.points} แต้มสะสม
            </span>
          </div>
          <p className="text-[11px] mt-3 flex items-start gap-1" style={{ color: MUTED }}>
            <Info size={11} className="flex-shrink-0 mt-0.5" />
            <span>ต่ออายุ: ขายบริการ &quot;สมาชิก 30 วัน&quot; ที่ POS — ระบบจะปิดรอบเก่าและเปิดรอบใหม่ให้อัตโนมัติ</span>
          </p>
          {heldCycle && !isPending && (
            <div className="mt-3 rounded-lg px-3 py-2 text-xs" style={{ background: "#FFF7ED", color: "#9A3412", border: "1px solid #FED7AA" }}>
              <b>จ่ายล่วงหน้าแล้ว 1 รอบ</b> ({fmt(heldCycle.paidAmount)} · {new Date(heldCycle.startedAt).toLocaleDateString("th-TH", { day: "numeric", month: "short" })}) — <b>รอเปิดใช้งาน</b>
              <p className="mt-0.5" style={{ color: MUTED }}>
                {isActive ? "กดเปิดใช้งานเมื่อลูกค้ามาครั้งถัดไปหลังรอบนี้หมด (ถ้ากดตอนนี้ จะเริ่มต่อจากรอบปัจจุบัน)" : "กดเปิดใช้งานเมื่อลูกค้ามา — เริ่มนับ 30 วันจากวันที่กด"}
              </p>
            </div>
          )}
          {(isPending || heldCycle) && (
            <button
              onClick={handleActivateNow}
              disabled={saving}
              className="mt-3 w-full py-2 rounded-lg text-xs font-semibold text-white"
              style={{ background: PRIMARY }}
            >
              <Zap size={11} className="inline mr-1" />
              {saving ? "กำลังเปิด..." : heldStart ? `เปิดใช้รอบที่จ่ายไว้ (เริ่ม ${heldStart.toLocaleDateString("th-TH", { day: "numeric", month: "short" })})` : "เปิดใช้งานตอนนี้ (30 วัน)"}
            </button>
          )}
        </div>
      )}

      {/* ── No membership ── */}
      {!m && !editing && (
        <div className="rounded-xl border-2 border-dashed p-4 text-center" style={{ borderColor: BORDER, color: MUTED }}>
          <p className="text-sm font-medium">ยังไม่ได้สมัครสมาชิก</p>
          <p className="text-xs mt-1">กด &quot;ลงทะเบียนสมาชิก&quot; เพื่อเริ่มต้น</p>
        </div>
      )}

      {/* ── Edit / register form ── */}
      {editing && (
        <div className="rounded-xl border p-4 space-y-4" style={{ borderColor: BORDER, background: "#FAFAFA" }}>
          <p className="text-sm font-semibold" style={{ color: TEXT }}>
            {m ? "แก้ไขข้อมูลสมาชิก" : "ลงทะเบียนสมาชิกใหม่"}
          </p>

          {/* Pending activation toggle */}
          <div>
            <label className="flex items-center gap-2 text-sm cursor-pointer" style={{ color: TEXT }}>
              <input
                type="checkbox"
                checked={pendingActivation}
                onChange={e => setPendingActivation(e.target.checked)}
                className="rounded"
              />
              <span>ชำระเงินแล้ว แต่ยังไม่เปิดใช้งาน (Pending)</span>
            </label>
            <p className="text-xs mt-1 ml-6" style={{ color: MUTED }}>
              สมาชิกจะไม่นับวันหมดอายุ จนกว่าจะกด &quot;เปิดใช้งาน&quot;
            </p>
          </div>

          {/* Activation date */}
          <div>
            <label className="block text-xs mb-2 font-medium" style={{ color: MUTED }}>วันที่ซื้อ / เริ่มใช้</label>
            <input
              type="date"
              value={activatedAt}
              onChange={e => setActivatedAt(e.target.value)}
              className="w-full px-3 py-2 text-sm rounded-xl border"
              style={{ borderColor: BORDER, color: TEXT }}
            />
          </div>

          {/* Expiry */}
          <div>
            <label className="block text-xs mb-2 font-medium" style={{ color: MUTED }}>วันหมดอายุ</label>
            <div className="flex items-center gap-3 mb-2">
              <label className="flex items-center gap-1.5 text-sm cursor-pointer" style={{ color: TEXT }}>
                <input
                  type="checkbox"
                  checked={noExpiry}
                  onChange={e => setNoExpiry(e.target.checked)}
                  className="rounded"
                />
                ไม่หมดอายุ
              </label>
            </div>
            {!noExpiry && (
              <input
                type="date"
                value={expiresAt}
                onChange={e => setExpiresAt(e.target.value)}
                className="w-full px-3 py-2 text-sm rounded-xl border"
                style={{ borderColor: BORDER, color: TEXT }}
              />
            )}
          </div>

          {/* Usages */}
          <div>
            <label className="block text-xs mb-1 font-medium" style={{ color: MUTED }}>
              จำนวนครั้งที่ใช้สิทธิ์ได้ (0 = ไม่จำกัด)
            </label>
            <input
              type="number" min={0}
              value={usagesAllowed}
              onChange={e => setUsagesAllowed(Number(e.target.value))}
              className="w-full px-3 py-2 text-sm rounded-xl border"
              style={{ borderColor: BORDER, color: TEXT }}
            />
          </div>

          {error && <p className="text-sm text-red-600">{error}</p>}

          <div className="flex justify-end gap-2">
            <button
              onClick={() => { setEditing(false); setError(""); }}
              className="px-4 py-2 text-sm rounded-xl border font-medium"
              style={{ borderColor: BORDER, color: MUTED }}
            >ยกเลิก</button>
            <button
              onClick={m ? handleSaveEdit : handleRegister}
              disabled={saving}
              className="flex items-center gap-2 px-5 py-2 text-sm rounded-xl font-medium text-white"
              style={{ background: saving ? MUTED : PRIMARY }}
            >
              <Save size={14} />
              {saving ? "กำลังบันทึก..." : m ? "บันทึก" : "ลงทะเบียน"}
            </button>
          </div>
        </div>
      )}
    </section>
  );
}

// ─── Membership purchase history (cycles) ────────────────────────────────────

function MembershipCyclesSection({
  customer,
}: {
  customer: Customer;
}) {
  const cycles = customer.membershipCycles ?? [];
  if (cycles.length === 0) return null;

  return (
    <section>
      <h3 className="text-xs font-semibold uppercase tracking-widest mb-3" style={{ color: PRIMARY }}>
        ประวัติการซื้อสมาชิก ({cycles.length})
      </h3>
      <div className="rounded-xl overflow-hidden" style={{ border: `1px solid ${BORDER}` }}>
        <table className="w-full text-sm">
          <thead style={{ background: BG, color: MUTED }}>
            <tr className="text-left text-xs">
              <th className="px-3 py-2 font-medium">ชื่อคอร์ส</th>
              <th className="px-3 py-2 font-medium">วันที่ซื้อ</th>
              <th className="px-3 py-2 font-medium">การชำระเงิน</th>
              <th className="px-3 py-2 font-medium">การใช้งาน</th>
              <th className="px-3 py-2 font-medium">หมดอายุ</th>
              <th className="px-3 py-2 font-medium">สถานะ</th>
            </tr>
          </thead>
          <tbody>
            {cycles.map((cy, i) => {
              const isHeld     = cy.closedAt == null && cy.startedAt === cy.endedAt;
              const isOpen     = cy.closedAt == null && !isHeld;
              const usageCount = isOpen
                ? (customer.membership?.usagesUsed ?? 0)
                : cy.bookingsUsed;
              return (
                <tr key={cy.id} className="border-t" style={{ borderColor: "#F5EFE9" }}>
                  <td className="px-3 py-3">
                    <div className="flex items-center gap-1.5">
                      <Receipt size={13} style={{ color: isOpen ? "#16a34a" : MUTED }} />
                      <span className="font-medium" style={{ color: TEXT }}>สมาชิก 30 วัน</span>
                    </div>
                    {cy.notes && (
                      <p className="text-[10px] italic mt-0.5" style={{ color: MUTED }}>
                        &ldquo;{cy.notes}&rdquo;
                      </p>
                    )}
                  </td>
                  <td className="px-3 py-3 text-xs" style={{ color: TEXT }}>
                    {fmtDateTime(cy.startedAt)}
                  </td>
                  <td className="px-3 py-3 text-xs">
                    <p className="font-semibold" style={{ color: TEXT }}>
                      {cy.paidAmount > 0 ? fmt(cy.paidAmount) : <span style={{ color: MUTED }}>—</span>}
                    </p>
                    <p style={{ color: MUTED }}>{paymentMethodLabel(cy.paymentMethod)}</p>
                  </td>
                  <td className="px-3 py-3 text-xs" style={{ color: TEXT }}>
                    <span className="font-medium">{usageCount}</span> ครั้ง
                    {isOpen && (
                      <span className="text-[10px]" style={{ color: MUTED }}> (กำลังใช้)</span>
                    )}
                  </td>
                  <td className="px-3 py-3 text-xs" style={{ color: TEXT }}>
                    {isHeld ? <span style={{ color: MUTED }}>เริ่มนับเมื่อเปิดใช้งาน</span> : fmtDateOnly(cy.endedAt)}
                  </td>
                  <td className="px-3 py-3">
                    <span
                      className="text-[10px] px-2 py-0.5 rounded-full font-medium inline-block"
                      style={
                        isOpen
                          ? { background: "#DCFCE7", color: "#166534" }
                          : { background: "#F3F4F6", color: "#6B7280" }
                      }
                    >
                      {isHeld ? "รอเปิดใช้งาน" : isOpen ? "ใช้งานอยู่" : "ปิดแล้ว"}
                    </span>
                    {!isOpen && cy.closedAt && i === 0 && (
                      <p className="text-[10px] mt-0.5" style={{ color: MUTED }}>
                        ปิด {fmtDateOnly(cy.closedAt)}
                      </p>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="text-[11px] mt-2 flex items-start gap-1" style={{ color: MUTED }}>
        <Info size={11} className="flex-shrink-0 mt-0.5" />
        <span>ทุกครั้งที่ขาย &quot;สมาชิก 30 วัน&quot; ที่ POS จะถูกบันทึกเป็นรอบใหม่อัตโนมัติ</span>
      </p>
    </section>
  );
}

// ─── Packages section (used inside CustomerDetailModal) ──────────────────────

const PACKAGE_OPTIONS = [
  { sku: "svc-buffet", nameTh: "Buffet 30 วัน",        defaultDays: 30 },
  { sku: "svc-pkg5",   nameTh: "แพ็กเกจ 5 ครั้ง (90 วัน)", defaultDays: 90 },
];

function PackageRow({
  p, customerId, onChanged,
}: {
  p: PackageInfo;
  customerId: string;
  onChanged: () => void;
}) {
  const [editing,           setEditing]           = useState(false);
  const [startedAt,         setStartedAt]         = useState(p.startedAt.slice(0, 10));
  const [expiresAt,         setExpiresAt]         = useState(p.expiresAt.slice(0, 10));
  const [usagesUsed,        setUsagesUsed]        = useState(p.usagesUsed);
  const [pendingActivation, setPendingActivation] = useState(!!p.pendingActivation);
  const [saving,            setSaving]            = useState(false);
  const [error,             setError]             = useState("");

  const isPending     = !!p.pendingActivation;
  const expiresLabel  = new Date(p.expiresAt).toLocaleDateString("th-TH", { day: "numeric", month: "short", year: "numeric" });
  const startedLabel  = new Date(p.startedAt).toLocaleDateString("th-TH", { day: "numeric", month: "short", year: "numeric" });
  const daysLeft      = Math.max(0, Math.ceil((new Date(p.expiresAt).getTime() - Date.now()) / (24 * 60 * 60 * 1000)));

  async function handleSave() {
    setSaving(true);
    setError("");
    try {
      const res = await fetch(`/api/admin/customers/${customerId}/packages/${p.id}`, {
        method:  "PATCH",
        headers: { "Content-Type": "application/json" },
        body:    JSON.stringify({ startedAt, expiresAt, usagesUsed, pendingActivation }),
      });
      if (!res.ok) throw new Error((await res.json()).error ?? "เกิดข้อผิดพลาด");
      onChanged();
      setEditing(false);
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "เกิดข้อผิดพลาด");
    } finally {
      setSaving(false);
    }
  }

  async function handleActivate() {
    setSaving(true);
    try {
      const res = await fetch(`/api/admin/customers/${customerId}/packages/${p.id}`, {
        method:  "PATCH",
        headers: { "Content-Type": "application/json" },
        body:    JSON.stringify({ activate: true }),
      });
      if (!res.ok) throw new Error((await res.json()).error ?? "เปิดใช้งานไม่สำเร็จ");
      onChanged();
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "เกิดข้อผิดพลาด");
    } finally {
      setSaving(false);
    }
  }

  async function handleUseNow() {
    if (p.usageLimit > 0 && p.usagesUsed >= p.usageLimit) {
      setError("ใช้ครบแล้ว");
      return;
    }
    setSaving(true);
    setError("");
    try {
      const res = await fetch(`/api/admin/customers/${customerId}/packages/${p.id}`, {
        method:  "PATCH",
        headers: { "Content-Type": "application/json" },
        body:    JSON.stringify({ usagesUsed: p.usagesUsed + 1 }),
      });
      if (!res.ok) throw new Error((await res.json()).error ?? "เกิดข้อผิดพลาด");
      onChanged();
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "เกิดข้อผิดพลาด");
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete() {
    if (!confirm(`ลบแพ็กเกจ "${p.nameTh}" ออกจากลูกค้านี้?`)) return;
    setSaving(true);
    try {
      const res = await fetch(`/api/admin/customers/${customerId}/packages/${p.id}`, { method: "DELETE" });
      if (!res.ok) throw new Error((await res.json()).error ?? "ลบไม่สำเร็จ");
      onChanged();
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "เกิดข้อผิดพลาด");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div
      className="rounded-xl border p-4"
      style={{
        borderColor: isPending ? "#FCD34D" : "#BFDBFE",
        background:  isPending ? "#FFFBEB" : "#EFF6FF",
      }}
    >
      <div className="flex items-center justify-between mb-2 gap-2">
        <p className="font-semibold text-sm flex-1" style={{ color: isPending ? "#92400E" : "#1E3A8A" }}>{p.nameTh}</p>
        <span
          className="text-xs px-2 py-0.5 rounded-full font-medium"
          style={
            isPending
              ? { background: "#FEF3C7", color: "#92400E" }
              : { background: "#DBEAFE", color: "#1E40AF" }
          }
        >
          {isPending ? ((p.paidAmount ?? 0) > 0 ? "จ่ายแล้ว · รอเปิดใช้งาน" : "รอเปิดใช้งาน") : "ใช้งานได้"}
        </span>
        {!editing && (
          <div className="flex gap-1 flex-wrap">
            {isPending && (
              <button
                onClick={handleActivate}
                disabled={saving}
                className="flex items-center gap-1 px-2 py-1 rounded-lg text-xs font-medium text-white"
                style={{ background: PRIMARY }}
              >
                <Zap size={11} /> เปิดใช้
              </button>
            )}
            {!isPending && p.usageLimit > 0 && p.usagesUsed < p.usageLimit && (
              <button
                onClick={handleUseNow}
                disabled={saving}
                className="flex items-center gap-1 px-2 py-1 rounded-lg text-xs font-medium text-white"
                style={{ background: "#374151" }}
                title="นับการใช้งาน 1 ครั้งทันที"
              >
                <Zap size={11} /> ใช้ 1 ครั้ง
              </button>
            )}
            <button
              onClick={() => setEditing(true)}
              className="p-1 rounded-lg hover:bg-white/60"
              title="แก้ไข"
            >
              <Pencil size={13} color="#2563EB" />
            </button>
            <button onClick={handleDelete} className="p-1 rounded-lg hover:bg-red-50" title="ลบ">
              <Trash2 size={13} color="#EF4444" />
            </button>
          </div>
        )}
      </div>

      {!editing ? (
        <div className="grid grid-cols-2 gap-x-4 gap-y-1.5 text-xs" style={{ color: isPending ? "#92400E" : "#3B5998" }}>
          <span>{isPending ? "บันทึก" : "เริ่ม"} <strong style={{ color: isPending ? "#78350F" : "#1E3A8A" }}>{startedLabel}</strong></span>
          {isPending
            ? <span>ยังไม่เริ่มนับวัน</span>
            : isNoExpiryDate(p.expiresAt)
            ? <span><strong style={{ color: "#1E3A8A" }}>ไม่มีวันหมดอายุ</strong></span>
            : <span>หมดอายุ <strong style={{ color: isPending ? "#78350F" : "#1E3A8A" }}>{expiresLabel}</strong>{!isPending && ` (${daysLeft} วัน)`}</span>}
          <span>
            {p.usagesLeft !== null
              ? <>ยังใช้ได้อีก <strong style={{ color: isPending ? "#78350F" : "#1E3A8A" }}>{p.usagesLeft}</strong> ครั้ง จากทั้งหมด {p.usageLimit} ครั้ง (ใช้ไปแล้ว {p.usagesUsed})</>
              : <>ใช้แล้ว <strong style={{ color: isPending ? "#78350F" : "#1E3A8A" }}>{p.usagesUsed}</strong> ครั้ง (ไม่จำกัด)</>}
          </span>
        </div>
      ) : (
        <div className="space-y-3 mt-2">
          <label className="flex items-center gap-2 text-xs" style={{ color: TEXT }}>
            <input
              type="checkbox"
              checked={pendingActivation}
              onChange={e => setPendingActivation(e.target.checked)}
              className="rounded"
            />
            ชำระเงินแล้ว แต่ยังไม่เปิดใช้งาน
          </label>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="block text-xs mb-1" style={{ color: MUTED }}>วันที่ซื้อ / เริ่มใช้</label>
              <input
                type="date"
                value={startedAt}
                onChange={e => setStartedAt(e.target.value)}
                className="w-full px-2 py-1.5 text-xs rounded-lg border"
                style={{ borderColor: BORDER, color: TEXT, background: "white" }}
              />
            </div>
            <div>
              <label className="block text-xs mb-1" style={{ color: MUTED }}>วันหมดอายุ</label>
              <input
                type="date"
                value={expiresAt}
                onChange={e => setExpiresAt(e.target.value)}
                className="w-full px-2 py-1.5 text-xs rounded-lg border"
                style={{ borderColor: BORDER, color: TEXT, background: "white" }}
              />
            </div>
          </div>
          {p.usageLimit > 0 && (
            <div>
              <label className="block text-xs mb-1" style={{ color: MUTED }}>ใช้ไปแล้ว (จาก {p.usageLimit})</label>
              <input
                type="number" min={0} max={p.usageLimit}
                value={usagesUsed}
                onChange={e => setUsagesUsed(Number(e.target.value))}
                className="w-full px-2 py-1.5 text-xs rounded-lg border"
                style={{ borderColor: BORDER, color: TEXT, background: "white" }}
              />
            </div>
          )}
          {error && <p className="text-xs text-red-600">{error}</p>}
          <div className="flex justify-end gap-2">
            <button
              onClick={() => { setEditing(false); setError(""); }}
              className="px-3 py-1.5 text-xs rounded-lg border"
              style={{ borderColor: BORDER, color: MUTED, background: "white" }}
            >ยกเลิก</button>
            <button
              onClick={handleSave} disabled={saving}
              className="flex items-center gap-1 px-3 py-1.5 text-xs rounded-lg font-medium text-white"
              style={{ background: saving ? MUTED : PRIMARY }}
            >
              <Save size={11} /> {saving ? "บันทึก..." : "บันทึก"}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

function PackagesSection({ customer, onChanged }: { customer: Customer; onChanged: () => void }) {
  const pkgs = customer.packages ?? [];
  const [adding,            setAdding]            = useState(false);
  const [sku,               setSku]               = useState(PACKAGE_OPTIONS[0].sku);
  const [startedAt,         setStartedAt]         = useState(new Date().toISOString().slice(0, 10));
  const [expiresAt,         setExpiresAt]         = useState("");
  const [pendingActivation, setPendingActivation] = useState(false);
  const [saving,            setSaving]            = useState(false);
  const [error,             setError]             = useState("");

  function defaultExpiry(skuValue: string, start: string) {
    const opt = PACKAGE_OPTIONS.find(o => o.sku === skuValue);
    if (!opt || !start) return "";
    const d = new Date(start);
    d.setDate(d.getDate() + opt.defaultDays);
    return d.toISOString().slice(0, 10);
  }

  useEffect(() => {
    if (adding && !expiresAt) setExpiresAt(defaultExpiry(sku, startedAt));
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [adding, sku, startedAt]);

  async function handleAdd() {
    setSaving(true);
    setError("");
    try {
      const res = await fetch(`/api/admin/customers/${customer.id}/packages`, {
        method:  "POST",
        headers: { "Content-Type": "application/json" },
        body:    JSON.stringify({
          sku,
          startedAt,
          expiresAt: expiresAt || defaultExpiry(sku, startedAt),
          pendingActivation,
        }),
      });
      if (!res.ok) throw new Error((await res.json()).error ?? "เพิ่มไม่สำเร็จ");
      onChanged();
      setAdding(false);
      setStartedAt(new Date().toISOString().slice(0, 10));
      setExpiresAt("");
      setPendingActivation(false);
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "เกิดข้อผิดพลาด");
    } finally {
      setSaving(false);
    }
  }

  return (
    <section>
      <div className="flex items-center justify-between mb-3">
        <h3 className="text-xs font-semibold uppercase tracking-widest" style={{ color: PRIMARY }}>
          แพ็กเกจที่ใช้งานได้
        </h3>
        {!adding && (
          <button
            onClick={() => setAdding(true)}
            className="flex items-center gap-1 px-2 py-1 rounded-lg text-xs font-medium text-white"
            style={{ background: PRIMARY }}
          >
            <Plus size={11} /> เพิ่มแพ็กเกจ
          </button>
        )}
      </div>

      {adding && (
        <div className="rounded-xl border p-4 space-y-3 mb-3" style={{ borderColor: BORDER, background: "#FAFAFA" }}>
          <p className="text-sm font-semibold" style={{ color: TEXT }}>เพิ่มแพ็กเกจให้ลูกค้า</p>
          <div>
            <label className="block text-xs mb-1 font-medium" style={{ color: MUTED }}>แพ็กเกจ</label>
            <select
              value={sku}
              onChange={e => { setSku(e.target.value); setExpiresAt(defaultExpiry(e.target.value, startedAt)); }}
              className="w-full px-3 py-2 text-sm rounded-xl border"
              style={{ borderColor: BORDER, color: TEXT, background: "white" }}
            >
              {PACKAGE_OPTIONS.map(o => <option key={o.sku} value={o.sku}>{o.nameTh}</option>)}
            </select>
          </div>
          <label className="flex items-center gap-2 text-sm cursor-pointer" style={{ color: TEXT }}>
            <input
              type="checkbox"
              checked={pendingActivation}
              onChange={e => setPendingActivation(e.target.checked)}
              className="rounded"
            />
            ชำระเงินแล้ว แต่ยังไม่เปิดใช้งาน
          </label>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="block text-xs mb-1" style={{ color: MUTED }}>วันที่ซื้อ / เริ่มใช้</label>
              <input
                type="date"
                value={startedAt}
                onChange={e => { setStartedAt(e.target.value); setExpiresAt(defaultExpiry(sku, e.target.value)); }}
                className="w-full px-2 py-1.5 text-xs rounded-lg border"
                style={{ borderColor: BORDER, color: TEXT, background: "white" }}
              />
            </div>
            <div>
              <label className="block text-xs mb-1" style={{ color: MUTED }}>วันหมดอายุ</label>
              <input
                type="date"
                value={expiresAt}
                onChange={e => setExpiresAt(e.target.value)}
                className="w-full px-2 py-1.5 text-xs rounded-lg border"
                style={{ borderColor: BORDER, color: TEXT, background: "white" }}
              />
            </div>
          </div>
          {error && <p className="text-xs text-red-600">{error}</p>}
          <div className="flex justify-end gap-2">
            <button
              onClick={() => { setAdding(false); setError(""); }}
              className="px-3 py-1.5 text-xs rounded-lg border"
              style={{ borderColor: BORDER, color: MUTED, background: "white" }}
            >ยกเลิก</button>
            <button
              onClick={handleAdd} disabled={saving}
              className="flex items-center gap-1 px-3 py-1.5 text-xs rounded-lg font-medium text-white"
              style={{ background: saving ? MUTED : PRIMARY }}
            >
              <Save size={11} /> {saving ? "บันทึก..." : "บันทึก"}
            </button>
          </div>
        </div>
      )}

      {pkgs.length === 0 ? (
        <div className="rounded-xl border-2 border-dashed p-4 text-center" style={{ borderColor: BORDER, color: MUTED }}>
          <p className="text-sm font-medium">ยังไม่มีแพ็กเกจที่ใช้งานได้</p>
          <p className="text-xs mt-1">แพ็กเกจจะถูกเปิดใช้อัตโนมัติเมื่อขายผ่าน POS</p>
        </div>
      ) : (
        <div className="space-y-2">
          {pkgs.map(p => (
            <PackageRow key={p.id} p={p} customerId={customer.id} onChanged={onChanged} />
          ))}
        </div>
      )}
    </section>
  );
}

// ─── Customer Detail Modal — the big one ─────────────────────────────────────

function CustomerDetailModal({ customer: initial, onClose, onSaved, onDeleted }: {
  customer: Customer;
  onClose: () => void;
  onSaved: (c: Customer) => void;
  onDeleted: (id: string) => void;
}) {
  const [customer,  setCustomer]  = useState<Customer>(initial);
  const [editMode,  setEditMode]  = useState(false);
  const [bookings,  setBookings]  = useState<BookingRecord[] | null>(null);

  // editable fields
  const [name,        setName]        = useState(customer.name);
  const [nickname,    setNickname]    = useState(customer.nickname ?? "");
  const [phone,       setPhone]       = useState(customer.phone);
  const [email,       setEmail]       = useState(customer.email ?? "");
  const [gender,      setGender]      = useState(customer.gender ?? "");
  const [dateOfBirth, setDateOfBirth] = useState(
    customer.dateOfBirth ? new Date(customer.dateOfBirth).toISOString().slice(0, 10) : ""
  );
  const [saving,      setSaving]      = useState(false);
  const [error,       setError]       = useState("");

  // delete confirmation
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [deleting,          setDeleting]          = useState(false);

  // Load fresh customer data on mount — list items don't carry packages/full detail
  useEffect(() => {
    fetch(`/api/admin/customers/${customer.id}`)
      .then(r => r.ok ? r.json() : null)
      .then(data => { if (data) setCustomer(data); })
      .catch(() => {});
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [customer.id]);

  // Load booking history once on mount
  useEffect(() => {
    fetch(`/api/admin/customers/${customer.id}/bookings`)
      .then(r => r.json())
      .then(setBookings)
      .catch(() => setBookings([]));
  }, [customer.id]);

  // Split bookings into upcoming vs past
  const { upcoming, past } = useMemo(() => {
    if (!bookings) return { upcoming: [], past: [] };
    const today = new Date(); today.setHours(0,0,0,0);
    const up: BookingRecord[] = []; const ps: BookingRecord[] = [];
    for (const b of bookings) {
      const d = new Date(b.date);
      if (d >= today && (b.status === "PENDING" || b.status === "CONFIRMED")) up.push(b);
      else ps.push(b);
    }
    return { upcoming: up.sort((a, b) => a.date.localeCompare(b.date)), past: ps };
  }, [bookings]);

  const completedTotal = useMemo(() => {
    if (!bookings) return 0;
    return bookings.filter(b => b.status === "COMPLETED").reduce((sum, b) => sum + b.totalPrice, 0);
  }, [bookings]);

  async function handleSave() {
    if (!name.trim())  { setError("กรุณากรอกชื่อ"); return; }
    if (!phone.trim()) { setError("กรุณากรอกเบอร์โทร"); return; }
    setSaving(true);
    setError("");
    try {
      const res = await fetch(`/api/admin/customers/${customer.id}`, {
        method:  "PATCH",
        headers: { "Content-Type": "application/json" },
        body:    JSON.stringify({
          name:        name.trim(),
          nickname:    nickname.trim() || null,
          phone:       phone.trim(),
          email:       email.trim() || null,
          gender:      gender || null,
          dateOfBirth: dateOfBirth || null,
        }),
      });
      if (!res.ok) throw new Error((await res.json()).error ?? "บันทึกไม่สำเร็จ");
      const saved: Customer = await res.json();
      setCustomer(saved);
      onSaved(saved);
      setEditMode(false);
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "เกิดข้อผิดพลาด");
    } finally {
      setSaving(false);
    }
  }

  async function handleDeleteCustomer() {
    setDeleting(true);
    setError("");
    try {
      const res = await fetch(`/api/admin/customers/${customer.id}`, { method: "DELETE" });
      if (!res.ok) throw new Error((await res.json()).error ?? "ลบไม่สำเร็จ");
      onDeleted(customer.id);
      onClose();
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "เกิดข้อผิดพลาด");
      setDeleting(false);
      setShowDeleteConfirm(false);
    }
  }

  const joinDate = new Date(customer.createdAt).toLocaleDateString("th-TH", {
    day: "numeric", month: "long", year: "numeric",
  });

  return (
    <Modal>
      <div
        className="fixed inset-0 flex items-center justify-center p-4"
        style={{ background: "rgba(0,0,0,0.45)", zIndex: 99999 }}
        onClick={e => { if (e.target === e.currentTarget) onClose(); }}
      >
        <div
          className="w-full max-w-2xl rounded-2xl shadow-2xl overflow-hidden flex flex-col relative"
          style={{ background: "white", maxHeight: "92vh" }}
        >
          {/* ── Header with avatar + name + edit toggle ── */}
          <div className="px-6 pt-6 pb-5 border-b flex items-start gap-4 flex-shrink-0" style={{ borderColor: BORDER }}>
            <Avatar customer={customer} size={64} />

            <div className="flex-1 min-w-0">
              {editMode ? (
                <div className="space-y-1.5">
                  <input
                    value={name}
                    onChange={e => setName(e.target.value)}
                    placeholder="ชื่อจริง นามสกุล *"
                    className="text-lg font-semibold w-full px-2 py-1 rounded-lg border"
                    style={{ borderColor: BORDER, color: TEXT }}
                  />
                  <input
                    value={nickname}
                    onChange={e => setNickname(e.target.value)}
                    placeholder="ชื่อเล่น (เฉพาะชื่อเล่น)"
                    className="text-sm w-full px-2 py-1 rounded-lg border"
                    style={{ borderColor: BORDER, color: TEXT }}
                  />
                </div>
              ) : (
                <div>
                  <h2 className="text-xl font-semibold" style={{ color: TEXT }}>{customer.name}</h2>
                  {customer.nickname && (
                    <p className="text-sm" style={{ color: MUTED }}>ชื่อเล่น: {customer.nickname}</p>
                  )}
                </div>
              )}
              <div className="flex items-center gap-2 mt-1 flex-wrap">
                {customer.lineUserId && (
                  <span
                    className="text-xs px-2 py-0.5 rounded-full font-medium"
                    style={{ background: "#F0FFF4", color: "#166534", border: "1px solid #BBF7D0" }}
                  >
                    Line ✓
                  </span>
                )}
                {customer.membership && (
                  <span
                    className="text-xs px-2 py-0.5 rounded-full font-medium"
                    style={{ background: PRIMARY + "18", color: PRIMARY }}
                  >
                    {customer.membership.label}
                  </span>
                )}
                <span className="text-xs" style={{ color: MUTED }}>
                  สมาชิกตั้งแต่ {joinDate}
                </span>
                {/* Full customer screen (shared with the phone app): photos,
                    hair-colour record, merge duplicates. */}
                <a href={`/admin/customers/${customer.id}`}
                  className="text-xs px-2 py-0.5 rounded-full font-medium hover:underline"
                  style={{ color: "#2563EB", border: "1px solid #BFDBFE", background: "#EFF6FF" }}>
                  หน้าลูกค้าเต็ม · สีผม · รวมชื่อซ้ำ →
                </a>
              </div>
            </div>

            <div className="flex items-center gap-2">
              {!editMode && (
                <>
                  <button
                    onClick={() => setEditMode(true)}
                    className="flex items-center gap-1 px-3 py-1.5 rounded-xl text-xs font-medium transition-colors"
                    style={{ color: "#2563EB", border: "1px solid #BFDBFE", background: "#EFF6FF" }}
                  >
                    <Pencil size={12} /> แก้ไข
                  </button>
                  <button
                    onClick={() => setShowDeleteConfirm(true)}
                    className="flex items-center gap-1 px-3 py-1.5 rounded-xl text-xs font-medium transition-colors"
                    style={{ color: "#DC2626", border: "1px solid #FECACA", background: "#FEF2F2" }}
                    title="ลบลูกค้า"
                  >
                    <Trash2 size={12} /> ลบ
                  </button>
                </>
              )}
              <button onClick={onClose} className="p-1.5 rounded-lg hover:bg-gray-100">
                <X size={18} color={MUTED} />
              </button>
            </div>
          </div>

          {/* ── Scrollable body ── */}
          <div className="flex-1 overflow-y-auto px-6 py-5 space-y-6">
            {/* Quick stats */}
            <div className="grid grid-cols-3 gap-3">
              <div className="rounded-xl p-3" style={{ background: BG, border: `1px solid ${BORDER}` }}>
                <p className="text-xs" style={{ color: MUTED }}>การจองทั้งหมด</p>
                <p className="text-lg font-semibold" style={{ color: TEXT }}>{customer._count.bookings}</p>
              </div>
              <div className="rounded-xl p-3" style={{ background: BG, border: `1px solid ${BORDER}` }}>
                <p className="text-xs" style={{ color: MUTED }}>กำลังจะมาถึง</p>
                <p className="text-lg font-semibold" style={{ color: "#1D4ED8" }}>{upcoming.length}</p>
              </div>
              <div className="rounded-xl p-3" style={{ background: BG, border: `1px solid ${BORDER}` }}>
                <p className="text-xs" style={{ color: MUTED }}>ยอดสะสม</p>
                <p className="text-lg font-semibold" style={{ color: PRIMARY }}>{fmt(completedTotal)}</p>
              </div>
            </div>

            {/* ── Personal Info ── */}
            <section>
              <h3 className="text-xs font-semibold uppercase tracking-widest mb-3" style={{ color: PRIMARY }}>
                ข้อมูลส่วนตัว
              </h3>
              <div className="rounded-xl border p-4 space-y-3" style={{ borderColor: BORDER, background: "white" }}>
                {/* Phone */}
                <InfoRow icon={<Phone size={14} />} label="เบอร์โทรศัพท์">
                  {editMode ? (
                    <input
                      value={phone} type="tel"
                      onChange={e => setPhone(e.target.value)}
                      className="w-full px-2 py-1 text-sm rounded-lg border"
                      style={{ borderColor: BORDER, color: TEXT }}
                    />
                  ) : (
                    <span className="text-sm" style={{ color: TEXT }}>{customer.phone}</span>
                  )}
                </InfoRow>

                {/* Email */}
                <InfoRow icon={<Mail size={14} />} label="อีเมล">
                  {editMode ? (
                    <input
                      value={email} type="email"
                      onChange={e => setEmail(e.target.value)}
                      placeholder="example@email.com"
                      className="w-full px-2 py-1 text-sm rounded-lg border"
                      style={{ borderColor: BORDER, color: TEXT }}
                    />
                  ) : (
                    <span className="text-sm" style={{ color: customer.email ? TEXT : MUTED }}>
                      {customer.email || "—"}
                    </span>
                  )}
                </InfoRow>

                {/* LINE account link */}
                {!editMode && (
                  <InfoRow icon={<Link2 size={14} />} label="LINE">
                    <LineLinkButton customerId={customer.id} linked={!!customer.lineUserId} />
                  </InfoRow>
                )}

                {/* Gender */}
                <InfoRow icon={<UserIcon size={14} />} label="เพศ">
                  {editMode ? (
                    <div className="flex gap-2">
                      {["MALE","FEMALE","OTHER"].map(g => (
                        <button
                          key={g} type="button"
                          onClick={() => setGender(gender === g ? "" : g)}
                          className="px-3 py-1 text-xs rounded-lg border font-medium"
                          style={
                            gender === g
                              ? { background: PRIMARY, color: "white", borderColor: PRIMARY }
                              : { background: "white", color: MUTED, borderColor: BORDER }
                          }
                        >
                          {GENDER_LABEL[g]}
                        </button>
                      ))}
                    </div>
                  ) : (
                    <span className="text-sm" style={{ color: customer.gender ? TEXT : MUTED }}>
                      {customer.gender ? GENDER_LABEL[customer.gender] : "—"}
                    </span>
                  )}
                </InfoRow>

                {/* Date of Birth */}
                <InfoRow icon={<Calendar size={14} />} label="วันเกิด">
                  {editMode ? (
                    <input
                      type="date"
                      value={dateOfBirth}
                      onChange={e => setDateOfBirth(e.target.value)}
                      className="px-2 py-1 text-sm rounded-lg border"
                      style={{ borderColor: BORDER, color: dateOfBirth ? TEXT : MUTED }}
                    />
                  ) : (
                    <span className="text-sm" style={{ color: customer.dateOfBirth ? TEXT : MUTED }}>
                      {customer.dateOfBirth
                        ? new Date(customer.dateOfBirth).toLocaleDateString("th-TH", { day: "numeric", month: "long", year: "numeric" })
                        : "—"}
                    </span>
                  )}
                </InfoRow>
              </div>

              {editMode && (
                <div className="flex justify-end gap-2 mt-3">
                  {error && <p className="text-sm text-red-600 mr-auto">{error}</p>}
                  <button
                    onClick={() => {
                      setEditMode(false);
                      setName(customer.name);
                      setNickname(customer.nickname ?? "");
                      setPhone(customer.phone);
                      setEmail(customer.email ?? "");
                      setGender(customer.gender ?? "");
                      setDateOfBirth(customer.dateOfBirth ? new Date(customer.dateOfBirth).toISOString().slice(0, 10) : "");
                      setError("");
                    }}
                    className="px-4 py-2 text-sm rounded-xl border font-medium"
                    style={{ borderColor: BORDER, color: MUTED }}
                  >ยกเลิก</button>
                  <button
                    onClick={handleSave} disabled={saving}
                    className="flex items-center gap-2 px-4 py-2 text-sm rounded-xl font-medium text-white"
                    style={{ background: saving ? MUTED : PRIMARY }}
                  >
                    <Save size={13} />
                    {saving ? "กำลังบันทึก..." : "บันทึก"}
                  </button>
                </div>
              )}
            </section>

            {/* ── Membership Status ── */}
            <MembershipSection customer={customer} onUpdated={c => { setCustomer(c); onSaved(c); }} />

            {/* ── Membership Purchase History ── */}
            <MembershipCyclesSection customer={customer} />

            {/* ── Active Packages ── */}
            <PackagesSection
              customer={customer}
              onChanged={async () => {
                const res = await fetch(`/api/admin/customers/${customer.id}`);
                if (res.ok) {
                  const c = await res.json();
                  setCustomer(c);
                  onSaved(c);
                }
              }}
            />

            {/* ── Upcoming Bookings ── */}
            <section>
              <h3 className="text-xs font-semibold uppercase tracking-widest mb-3" style={{ color: PRIMARY }}>
                การจองที่กำลังจะมาถึง ({upcoming.length})
              </h3>
              {bookings === null ? (
                <p className="text-xs text-center py-4" style={{ color: MUTED }}>กำลังโหลด...</p>
              ) : upcoming.length === 0 ? (
                <div className="rounded-xl border-2 border-dashed p-4 text-center" style={{ borderColor: BORDER, color: MUTED }}>
                  <p className="text-sm">ไม่มีการจองที่กำลังจะมาถึง</p>
                </div>
              ) : (
                <div className="space-y-2">
                  {upcoming.map(b => <BookingRow key={b.id} booking={b} highlight />)}
                </div>
              )}
            </section>

            {/* ── Transaction History ── */}
            <section>
              <h3 className="text-xs font-semibold uppercase tracking-widest mb-3" style={{ color: PRIMARY }}>
                ประวัติการทำรายการ ({past.length})
              </h3>
              {past.length === 0 ? (
                <p className="text-xs py-4" style={{ color: MUTED }}>ยังไม่มีประวัติ</p>
              ) : (
                <div className="space-y-2">
                  {past.map(b => <BookingRow key={b.id} booking={b} />)}
                </div>
              )}
            </section>
          </div>

          {/* ── Delete confirmation overlay ── */}
          {showDeleteConfirm && (
            <div
              className="absolute inset-0 flex items-center justify-center p-6"
              style={{ background: "rgba(0,0,0,0.55)", zIndex: 10 }}
              onClick={(e) => { if (e.target === e.currentTarget && !deleting) setShowDeleteConfirm(false); }}
            >
              <div className="w-full max-w-sm rounded-2xl p-6" style={{ background: "white" }}>
                <div className="flex items-center gap-3 mb-4">
                  <div className="w-12 h-12 rounded-full flex items-center justify-center" style={{ background: "#FEF2F2" }}>
                    <Trash2 size={20} color="#DC2626" />
                  </div>
                  <div>
                    <h3 className="text-base font-semibold" style={{ color: TEXT }}>ลบลูกค้า?</h3>
                    <p className="text-xs" style={{ color: MUTED }}>{customer.name}</p>
                  </div>
                </div>
                <p className="text-sm mb-2" style={{ color: TEXT }}>
                  การลบจะลบลูกค้ารายนี้ <b>พร้อมประวัติการจองทั้งหมด</b> ({bookings?.length ?? 0} รายการ)
                  {customer.membership && " และข้อมูลสมาชิก"} ถาวร
                </p>
                <p className="text-xs mb-5" style={{ color: "#DC2626" }}>
                  การกระทำนี้ไม่สามารถย้อนกลับได้
                </p>
                {error && <p className="text-sm text-red-600 mb-3">{error}</p>}
                <div className="flex gap-2">
                  <button
                    onClick={() => setShowDeleteConfirm(false)}
                    disabled={deleting}
                    className="flex-1 py-2 rounded-xl border text-sm font-medium"
                    style={{ borderColor: BORDER, color: MUTED }}
                  >
                    ยกเลิก
                  </button>
                  <button
                    onClick={handleDeleteCustomer}
                    disabled={deleting}
                    className="flex-1 py-2 rounded-xl text-sm font-semibold text-white disabled:opacity-50"
                    style={{ background: "#DC2626" }}
                  >
                    {deleting ? "กำลังลบ..." : "ลบถาวร"}
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </Modal>
  );
}

// ─── Reusable rows ───────────────────────────────────────────────────────────

function InfoRow({ icon, label, children }: { icon: React.ReactNode; label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-center gap-3">
      <div className="flex items-center gap-2 w-32 flex-shrink-0" style={{ color: MUTED }}>
        {icon}
        <span className="text-xs font-medium">{label}</span>
      </div>
      <div className="flex-1 min-w-0">{children}</div>
    </div>
  );
}

function BookingRow({ booking, highlight }: { booking: BookingRecord; highlight?: boolean }) {
  const sc = STATUS_STYLE[booking.status] ?? STATUS_STYLE.PENDING;
  const dateStr = new Date(booking.date + (booking.date.length === 10 ? "T12:00:00" : ""))
    .toLocaleDateString("th-TH", { day: "numeric", month: "short", year: "numeric" });

  return (
    <a
      href={`/admin/bookings/${booking.id}`}
      title="เปิดหน้าการจอง (สลิป · ใบเสร็จ)"
      className="rounded-xl border p-3 flex items-center justify-between gap-3 hover:shadow-sm transition-shadow"
      style={{
        borderColor: highlight ? "#BFDBFE" : BORDER,
        background:  highlight ? "#EFF6FF" : "white",
      }}
    >
      <div className="flex-1 min-w-0">
        <p className="font-medium text-sm truncate" style={{ color: TEXT }}>
          {booking.service.nameTh || booking.service.name}
        </p>
        <div className="flex items-center gap-3 mt-0.5 text-xs flex-wrap" style={{ color: MUTED }}>
          <span className="flex items-center gap-1"><Calendar size={11} />{dateStr}</span>
          <span className="flex items-center gap-1"><Clock size={11} />{booking.startTime}–{booking.endTime}</span>
          <span className="flex items-center gap-1"><MapPin size={11} />{booking.branch.name}</span>
          {booking.staff && <span>· {booking.staff.name}</span>}
        </div>
      </div>
      <div className="flex flex-col items-end gap-1 flex-shrink-0">
        <span className="text-xs px-2 py-0.5 rounded-full font-medium" style={{ background: sc.bg, color: sc.color }}>
          {STATUS_LABEL[booking.status] ?? booking.status}
        </span>
        <span className="text-sm font-semibold" style={{ color: PRIMARY }}>{fmt(booking.totalPrice)}</span>
      </div>
    </a>
  );
}

// ─── Customer card (list row) ────────────────────────────────────────────────

function CustomerCard({ customer, onClick, highlightRef }: {
  customer: Customer;
  onClick: () => void;
  highlightRef?: React.Ref<HTMLDivElement>;
}) {
  const joinDate = new Date(customer.createdAt).toLocaleDateString("th-TH", {
    day: "numeric", month: "short", year: "numeric",
  });

  return (
    <div
      ref={highlightRef}
      onClick={onClick}
      className="rounded-2xl bg-white px-5 py-4 flex items-center gap-4 cursor-pointer hover:shadow-md transition-all"
      style={{ border: `1.5px solid ${BORDER}` }}
    >
      <Avatar customer={customer} size={40} />

      <div className="flex-1 min-w-0">
        <div className="flex items-center gap-2 flex-wrap">
          <p className="font-semibold text-sm" style={{ color: TEXT }}>
            {customerLabel(customer)}
          </p>
          {customer.membership && (
            <span
              className="text-xs px-2 py-0.5 rounded-full font-medium"
              style={{ background: PRIMARY + "18", color: PRIMARY }}
            >
              {customer.membership.label}
            </span>
          )}
          {customer.lineUserId && (
            <span
              className="text-xs px-2 py-0.5 rounded-full font-medium"
              style={{ background: "#F0FFF4", color: "#166534", border: "1px solid #BBF7D0" }}
            >
              Line ✓
            </span>
          )}
        </div>
        <div className="flex items-center gap-3 mt-0.5 flex-wrap">
          <span className="flex items-center gap-1 text-xs" style={{ color: MUTED }}>
            <Phone size={11} />{customer.phone}
          </span>
          {customer.email && (
            <span className="flex items-center gap-1 text-xs" style={{ color: MUTED }}>
              <Mail size={11} />{customer.email}
            </span>
          )}
        </div>
      </div>

      <div className="text-right hidden sm:block">
        <p className="text-xs font-medium" style={{ color: TEXT }}>{customer._count.bookings} การจอง</p>
        <p className="text-xs" style={{ color: MUTED }}>{joinDate}</p>
      </div>
    </div>
  );
}

// ─── Summary bar ──────────────────────────────────────────────────────────────

function SummaryBar({ customers }: { customers: Customer[] }) {
  const withLine    = customers.filter(c => c.lineUserId).length;
  const withMember  = customers.filter(c => c.membership).length;
  const cards = [
    { label: "ลูกค้าทั้งหมด",    value: String(customers.length), color: TEXT },
    { label: "มีสมาชิก",         value: String(withMember),       color: PRIMARY },
    { label: "เชื่อมต่อ Line",   value: String(withLine),         color: "#166534" },
  ];
  return (
    <div className="grid grid-cols-3 gap-3 mb-6">
      {cards.map(c => (
        <div key={c.label} className="rounded-2xl p-4 bg-white" style={{ border: `1.5px solid ${BORDER}` }}>
          <p className="text-xs mb-1" style={{ color: MUTED }}>{c.label}</p>
          <p className="text-xl font-semibold" style={{ color: c.color }}>{c.value}</p>
        </div>
      ))}
    </div>
  );
}

// ─── Main component ───────────────────────────────────────────────────────────

type SortKey = "newest" | "oldest" | "name" | "bookings";

function isWalkinCustomer(c: { name: string; phone: string }) {
  return c.phone.startsWith("walkin-") || c.phone.startsWith("pos-") || c.name === "Walk-in";
}

export default function CustomersManager({ customers: initial }: Props) {
  const router       = useRouter();
  const searchParams = useSearchParams();

  const [customers,    setCustomers]    = useState<Customer[]>(initial);
  const [showAdd,      setShowAdd]      = useState(false);
  const [openId,       setOpenId]       = useState<string | null>(null);
  const [search,       setSearch]       = useState("");
  const [sort,         setSort]         = useState<SortKey>("name");
  const [showWalkin,   setShowWalkin]   = useState(false);

  const focusRef = useRef<HTMLDivElement | null>(null);

  // Open the modal automatically when navigated with ?id=xxx or ?phone=xxx (from POS)
  useEffect(() => {
    const id    = searchParams.get("id");
    const phone = searchParams.get("phone");
    if (id && customers.some(c => c.id === id)) {
      setOpenId(id);
      setTimeout(() => {
        focusRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
      }, 200);
    } else if (phone) {
      const match = customers.find(c => c.phone === phone);
      if (match) setOpenId(match.id);
      else setSearch(phone); // pre-fill search if not found
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function handleDeleted(id: string) {
    setCustomers(prev => prev.filter(c => c.id !== id));
    router.refresh();
  }

  function handleSaved(saved: Customer) {
    setCustomers(prev => {
      const idx = prev.findIndex(c => c.id === saved.id);
      if (idx >= 0) {
        const next = [...prev];
        next[idx] = saved;
        return next;
      }
      return [saved, ...prev];
    });
    router.refresh();
  }

  const filtered = useMemo(() => {
    let list = customers;
    // Separate walk-in from regular customers unless explicitly showing walk-ins
    if (!search.trim()) {
      list = showWalkin
        ? list.filter(isWalkinCustomer)
        : list.filter(c => !isWalkinCustomer(c));
    }
    if (search.trim()) {
      const q = search.toLowerCase();
      list = list.filter(c => matchesCustomer(c, search) || (c.email ?? "").toLowerCase().includes(q));
    }
    return [...list].sort((a, b) => {
      if (sort === "newest")   return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
      if (sort === "oldest")   return new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime();
      if (sort === "name")     return a.name.localeCompare(b.name, "th");
      if (sort === "bookings") return b._count.bookings - a._count.bookings;
      return 0;
    });
  }, [customers, search, sort, showWalkin]);

  // Group by first letter of name when sorting alphabetically.
  // NOTE: Thai locale sort doesn't keep same-initial names contiguous (e.g. "เก๋"
  // collates under ก, not เ), so a "consecutive run" grouping produced MULTIPLE
  // groups with the same initial → duplicate React keys → broken list reconciliation
  // (the list stopped updating on search). Merge all same-initial names into one
  // group via a Map so every `initial` key is unique.
  const grouped = useMemo(() => {
    if (sort !== "name") return null;
    const map = new Map<string, Customer[]>();
    for (const c of filtered) {
      const initial = c.name.charAt(0) || "#";
      const arr = map.get(initial);
      if (arr) arr.push(c);
      else map.set(initial, [c]);
    }
    return [...map.entries()].map(([initial, items]) => ({ initial, items }));
  }, [filtered, sort]);

  const focusId   = searchParams.get("id");
  const openedCustomer = customers.find(c => c.id === openId) ?? null;

  return (
    <div className="px-6 py-8 max-w-3xl">
      {/* header */}
      <div className="flex items-center justify-between mb-6">
        <div>
          <p className="text-xs uppercase tracking-widest mb-1" style={{ color: MUTED }}>CRM</p>
          <h1 className="text-2xl font-medium" style={{ color: TEXT }}>ลูกค้า</h1>
        </div>
        <div className="flex items-center gap-2">
        <Link href="/admin/customers/name-check"
          className="px-3 py-2 rounded-xl text-sm font-medium border"
          style={{ borderColor: BORDER, color: TEXT, background: "white" }}>
          ตรวจชื่อลูกค้า
        </Link>
        <button
          onClick={() => setShowAdd(true)}
          className="flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-medium text-white"
          style={{ background: PRIMARY }}
        >
          <UserPlus size={16} />
          เพิ่มลูกค้า
        </button>
        </div>
      </div>

      <SummaryBar customers={customers} />

      {/* search + sort */}
      <div className="flex gap-3 mb-5 items-center flex-wrap">
        <div className="relative flex-1 min-w-48">
          <Search size={14} className="absolute left-3 top-2.5" color={MUTED} />
          <input
            value={search}
            onChange={e => setSearch(e.target.value)}
            placeholder="ค้นหาชื่อ, เบอร์, อีเมล..."
            className="w-full pl-8 pr-3 py-2 text-sm rounded-xl border"
            style={{ borderColor: BORDER, color: TEXT }}
          />
        </div>
        <button
          onClick={() => setShowWalkin(v => !v)}
          className="flex items-center gap-1.5 px-3 py-2 text-sm rounded-xl border font-medium"
          style={
            showWalkin
              ? { background: "#374151", color: "white", borderColor: "#374151" }
              : { background: "white", color: MUTED, borderColor: BORDER }
          }
        >
          Walk-in
        </button>
        <div className="relative">
          <select
            value={sort}
            onChange={e => setSort(e.target.value as SortKey)}
            className="appearance-none pl-3 pr-8 py-2 text-sm rounded-xl border"
            style={{ borderColor: BORDER, color: TEXT, background: "white" }}
          >
            <option value="newest">ใหม่สุด</option>
            <option value="oldest">เก่าสุด</option>
            <option value="name">ชื่อ A–Z</option>
            <option value="bookings">การจองมากสุด</option>
          </select>
          <ChevronDown size={13} className="absolute right-2 top-2.5 pointer-events-none" color={MUTED} />
        </div>
        <p className="text-xs" style={{ color: MUTED }}>{filtered.length} คน{showWalkin ? " (walk-in)" : ""}</p>
      </div>

      {/* customer list */}
      {filtered.length === 0 ? (
        <div className="text-center py-16 rounded-2xl bg-white" style={{ border: `1.5px solid ${BORDER}` }}>
          <p className="text-sm" style={{ color: MUTED }}>
            {search ? "ไม่พบลูกค้าที่ค้นหา" : "ยังไม่มีลูกค้า"}
          </p>
        </div>
      ) : grouped ? (
        /* Alphabetical with initial-letter dividers */
        <div className="space-y-6">
          {grouped.map(({ initial, items }) => (
            <div key={initial}>
              <div className="flex items-center gap-3 mb-3">
                <span className="text-lg font-bold" style={{ color: PRIMARY }}>{initial}</span>
                <div className="flex-1 h-px" style={{ background: BORDER }} />
                <span className="text-xs" style={{ color: MUTED }}>{items.length}</span>
              </div>
              <div className="space-y-3">
                {items.map(c => (
                  <CustomerCard
                    key={c.id}
                    customer={c}
                    onClick={() => setOpenId(c.id)}
                    highlightRef={c.id === focusId ? focusRef : undefined}
                  />
                ))}
              </div>
            </div>
          ))}
        </div>
      ) : (
        /* Flat list for other sort modes */
        <div className="space-y-3">
          {filtered.map(c => (
            <CustomerCard
              key={c.id}
              customer={c}
              onClick={() => setOpenId(c.id)}
              highlightRef={c.id === focusId ? focusRef : undefined}
            />
          ))}
        </div>
      )}

      {/* Add new customer */}
      {showAdd && (
        <AddCustomerModal
          onClose={() => setShowAdd(false)}
          onSaved={handleSaved}
        />
      )}

      {/* Customer detail modal */}
      {openedCustomer && (
        <CustomerDetailModal
          customer={openedCustomer}
          onClose={() => setOpenId(null)}
          onSaved={handleSaved}
          onDeleted={handleDeleted}
        />
      )}
    </div>
  );
}
