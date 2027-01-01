"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ChevronRight, Search, UserPlus, X } from "lucide-react";
import type { BranchLite, StaffOverviewRow, TodaySlot } from "@/lib/staff-profile";
import type { PayBalance } from "@/lib/payslip-shared";
import { STATUS_META, weeklyOffText, type TodayStatus } from "@/lib/staff-status";
import { Avatar, BORDER, MUTED, PRIMARY, SOFT, StatusPill, TEXT, WARN, baht, dateTh, hm, hrs, inputCls, payLabel, send } from "./ui";

interface Props {
  people: StaffOverviewRow[];
  branches: BranchLite[];
  /** "/admin/staff" or "/admin/m/staff" — profiles live at `${basePath}/[id]`. */
  basePath: string;
  initialBranch?: string;
}

const COLS = "@4xl:grid @4xl:grid-cols-[minmax(190px,1.3fr)_minmax(200px,1.4fr)_minmax(190px,1.2fr)_90px_190px_20px] @4xl:items-center @4xl:gap-4";

function slotText(t: TodaySlot) {
  if (!t.clockIn) return null;
  return t.clockOut ? `เข้า ${hm(t.clockIn)} · ออก ${hm(t.clockOut)}` : `เข้า ${hm(t.clockIn)} · ยังไม่ออก`;
}

/** Everyone on the team, one entry per person: today, this month and base pay. */
export default function StaffOverview({ people, branches, basePath, initialBranch }: Props) {
  const [branch, setBranch] = useState(initialBranch && branches.some(b => b.id === initialBranch) ? initialBranch : "all");
  const [status, setStatus] = useState<TodayStatus | null>(null);
  const [q, setQ] = useState("");
  const [adding, setAdding] = useState(false);

  const branchName = useMemo(() => new Map(branches.map(b => [b.id, b.name])), [branches]);
  const dupNames = useMemo(() => {
    const names = people.map(p => p.name.trim());
    return new Set(names.filter((n, i) => names.indexOf(n) !== i));
  }, [people]);

  const inBranch = people.filter(p => branch === "all" || p.branchIds.includes(branch));
  const digits = q.replace(/\D/g, "");
  const shown = inBranch
    .filter(p => !status || p.status === status)
    .filter(p => !q.trim() || p.name.includes(q.trim()) || (digits.length >= 3 && (p.phone ?? "").replace(/\D/g, "").includes(digits)))
    .sort((a, b) => STATUS_META[a.status].order - STATUS_META[b.status].order || a.name.localeCompare(b.name, "th"));
  const count = (s: TodayStatus) => inBranch.filter(p => p.status === s).length;

  return (
    <div className="@container">
      {/* Today at a glance — tap to filter */}
      <div className="grid grid-cols-3 @2xl:grid-cols-5 gap-2 mb-4">
        {(Object.keys(STATUS_META) as TodayStatus[]).map(s => {
          const m = STATUS_META[s], on = status === s;
          return (
            <button key={s} onClick={() => setStatus(on ? null : s)} aria-pressed={on}
              className="rounded-xl px-3 py-2.5 text-left bg-white"
              style={{ border: `1.5px solid ${on ? PRIMARY : BORDER}` }}>
              <span className="block text-xl font-semibold tabular-nums" style={{ color: TEXT }}>{count(s)}</span>
              <span className="flex items-center gap-1.5 text-xs" style={{ color: MUTED }}>
                <span className="w-2 h-2 rounded-full flex-shrink-0" style={{ background: m.dot }} />{m.label}
              </span>
            </button>
          );
        })}
      </div>

      <div className="flex flex-wrap items-center gap-2 mb-3">
        {[{ id: "all", name: "ทุกสาขา" }, ...branches].map(b => (
          <button key={b.id} onClick={() => setBranch(b.id)} aria-pressed={branch === b.id}
            className="px-3 py-1.5 rounded-full text-sm font-medium"
            style={branch === b.id ? { background: PRIMARY, color: "white" } : { background: "white", color: MUTED, border: `1px solid ${BORDER}` }}>
            {b.name}
          </button>
        ))}
      </div>
      <div className="flex items-center gap-2 mb-4">
        <label className="relative flex-1 @2xl:max-w-xs">
          <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2" style={{ color: MUTED }} />
          <input value={q} onChange={e => setQ(e.target.value)} placeholder="ค้นหาชื่อหรือเบอร์" aria-label="ค้นหาพนักงาน"
            className={inputCls} style={{ borderColor: BORDER, color: TEXT, paddingLeft: 36 }} />
        </label>
        <button onClick={() => setAdding(v => !v)}
          className="ml-auto flex items-center gap-1.5 px-4 h-10 rounded-xl text-sm font-medium text-white whitespace-nowrap" style={{ background: PRIMARY }}>
          <UserPlus className="w-4 h-4" /> เพิ่มพนักงาน
        </button>
      </div>

      {adding && <AddForm branches={branches} branchId={branch === "all" ? branches[0]?.id ?? "" : branch} people={people} onClose={() => setAdding(false)} />}

      <div className={`hidden ${COLS} px-5 pb-2 text-xs font-medium`} style={{ color: MUTED }}>
        <span>พนักงาน</span><span>วันนี้</span><span>เดือนนี้</span><span>หยุดถัดไป</span><span className="text-right">เงินเดือนนี้</span><span />
      </div>
      {shown.length === 0 ? (
        <p className="rounded-2xl bg-white py-10 text-center text-sm" style={{ border: `1px solid ${BORDER}`, color: MUTED }}>ไม่พบพนักงานตามที่เลือก</p>
      ) : (
        <ul className="space-y-2">
          {shown.map(p => (
            <li key={p.key}>
              <Link href={`${basePath}/${p.id}`} prefetch={false}
                className={`block rounded-2xl bg-white px-4 py-3.5 @4xl:px-5 transition-colors hover:bg-[#FFFBF8] ${COLS}`}
                style={{ border: `1px solid ${BORDER}`, color: TEXT }}>
                <span className="flex items-center gap-3 min-w-0">
                  <Avatar name={p.name} url={p.avatarUrl} status={p.status} />
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center gap-1.5">
                      <span className="font-semibold text-base truncate">{p.name}</span>
                      {dupNames.has(p.name.trim()) && <Tag title="มีชื่อนี้มากกว่า 1 คน ถ้าเป็นคนเดียวกันให้ใส่เบอร์เดียวกัน">ชื่อซ้ำ</Tag>}
                      {!p.phone && <Tag>ไม่มีเบอร์</Tag>}
                      {!p.hasPin && <Tag>ไม่มี PIN</Tag>}
                    </span>
                    <span className="block text-xs truncate" style={{ color: MUTED }}>{p.branchIds.map(id => branchName.get(id)).join(" · ")}</span>
                  </span>
                  <span className="@4xl:hidden"><StatusPill status={p.status} /></span>
                </span>

                <span className="block mt-3 @4xl:mt-0 text-sm">
                  <span className="hidden @4xl:block mb-1"><StatusPill status={p.status} /></span>
                  {p.today.map((t, i) => (
                    <span key={i} className="block">
                      <span className="font-medium tabular-nums">{t.shift ?? "ไม่มีกะ"}</span>
                      <span style={{ color: MUTED }}> {t.branch}</span>
                      {slotText(t) && <span className="block text-xs tabular-nums" style={{ color: MUTED }}>{slotText(t)}</span>}
                    </span>
                  ))}
                </span>

                <span className="flex flex-wrap gap-x-3 gap-y-0.5 mt-2 @4xl:mt-0 text-sm tabular-nums">
                  <span>{p.month.days} วัน</span>
                  <span>OT {hrs(p.month.otHours)} ชม.</span>
                  {p.month.lateDays > 0 && <span style={{ color: WARN }}>สาย {p.month.lateDays} วัน</span>}
                  {p.month.missing > 0 && <span style={{ color: WARN }}>เวลาไม่ครบ {p.month.missing}</span>}
                </span>

                <span className="flex items-baseline justify-between gap-3 mt-2 pt-2 border-t @4xl:border-0 @4xl:contents text-sm" style={{ borderColor: "#F3E8DF" }}>
                  <span style={{ color: MUTED }}>
                    <span className="@4xl:hidden">หยุดถัดไป </span>{p.nextOff ? dateTh(p.nextOff) : "—"}
                    {p.weeklyOff.length > 0 && <span className="block text-xs">หยุด{weeklyOffText(p.weeklyOff)}</span>}
                  </span>
                  <span className="font-medium tabular-nums text-right" style={p.pay && p.pay.baseSatang <= 0 ? { color: WARN } : undefined}>
                    {p.pay ? payLabel(p.pay) : "—"}
                    {p.pay?.balance && <span className="hidden @4xl:block text-xs font-normal mt-1"><Paid b={p.pay.balance} /></span>}
                  </span>
                </span>
                {p.pay?.balance && (
                  <span className="flex justify-between gap-3 mt-2 px-3 py-2 rounded-lg text-sm tabular-nums @4xl:hidden" style={{ background: SOFT }}>
                    <Paid b={p.pay.balance} />
                  </span>
                )}
                <ChevronRight className="hidden @4xl:block w-4 h-4" style={{ color: MUTED }} />
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function Paid({ b }: { b: PayBalance }) {
  const over = b.remainingSatang < 0;
  return (
    <>
      <span className="block" style={{ color: MUTED }}>จ่ายแล้ว <span style={{ color: TEXT }}>{baht(b.paidSatang)}</span></span>
      <span className="block" style={{ color: over ? WARN : MUTED }}>{over ? "จ่ายเกิน" : "คงเหลือ"} <b className="font-semibold" style={{ color: over ? WARN : PRIMARY }}>{baht(Math.abs(b.remainingSatang))}</b></span>
    </>
  );
}

function Tag({ children, title }: { children: React.ReactNode; title?: string }) {
  return <span title={title} className="text-[11px] px-1.5 py-0.5 rounded-full whitespace-nowrap" style={{ background: "#FEF3C7", color: "#8A4B08" }}>{children}</span>;
}

function AddForm({ branches, branchId: initial, people, onClose }: { branches: BranchLite[]; branchId: string; people: StaffOverviewRow[]; onClose: () => void }) {
  const router = useRouter();
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [branchId, setBranchId] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  // People already on the team but not at this branch: one tap adds them, with the same PIN and pay.
  const others = people.filter(p => p.key !== p.id && !p.branchIds.includes(branchId));

  const run = async (url: string, body: unknown) => {
    setBusy(true); setErr("");
    const e = await send(url, "POST", body);
    setBusy(false);
    if (e) { setErr(e); return; }
    onClose();
    router.refresh();
  };

  return (
    <form className="mb-5 p-4 rounded-2xl bg-white" style={{ border: `1.5px solid ${PRIMARY}` }}
      onSubmit={e => { e.preventDefault(); if (!name.trim()) { setErr("ใส่ชื่อพนักงานก่อน"); return; } run("/api/admin/staff", { name: name.trim(), phone: phone.trim() || null, branchId }); }}>
      <div className="flex items-center justify-between mb-3">
        <p className="font-semibold" style={{ color: TEXT }}>เพิ่มพนักงาน</p>
        <button type="button" onClick={onClose} aria-label="ปิด" className="p-1" style={{ color: MUTED }}><X className="w-4 h-4" /></button>
      </div>
      <div className="grid gap-3 @2xl:grid-cols-3">
        <label className="text-xs" style={{ color: MUTED }}>สาขา
          <select value={branchId} onChange={e => setBranchId(e.target.value)} className={`${inputCls} mt-1`} style={{ borderColor: BORDER, color: TEXT }}>
            {branches.map(b => <option key={b.id} value={b.id}>{b.name}</option>)}
          </select>
        </label>
        <label className="text-xs" style={{ color: MUTED }}>ชื่อ
          <input value={name} onChange={e => setName(e.target.value)} className={`${inputCls} mt-1`} style={{ borderColor: BORDER, color: TEXT }} />
        </label>
        <label className="text-xs" style={{ color: MUTED }}>เบอร์โทร (ใช้เชื่อมข้ามสาขา)
          <input type="tel" value={phone} onChange={e => setPhone(e.target.value)} className={`${inputCls} mt-1`} style={{ borderColor: BORDER, color: TEXT }} />
        </label>
      </div>
      {others.length > 0 && (
        <div className="mt-3 p-3 rounded-xl" style={{ background: SOFT }}>
          <p className="text-xs mb-2" style={{ color: MUTED }}>หรือแตะชื่อคนจากสาขาอื่น เพื่อเพิ่มเข้าสาขานี้ (PIN และเงินเดือนเดิม)</p>
          <div className="flex flex-wrap gap-1.5">
            {others.map(o => (
              <button key={o.key} type="button" disabled={busy} onClick={() => run(`/api/admin/staff/${o.id}/branches`, { branchId, active: true })}
                className="px-3 py-1.5 rounded-full text-sm bg-white disabled:opacity-50" style={{ border: `1px solid ${BORDER}`, color: TEXT }}>+ {o.name}</button>
            ))}
          </div>
        </div>
      )}
      {err && <p role="alert" className="text-sm mt-2" style={{ color: WARN }}>{err}</p>}
      <button disabled={busy} className="mt-3 px-5 h-10 rounded-xl text-sm font-medium text-white disabled:opacity-50" style={{ background: PRIMARY }}>
        {busy ? "กำลังบันทึก…" : "บันทึก"}
      </button>
    </form>
  );
}
