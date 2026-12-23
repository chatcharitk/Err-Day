import Link from "next/link";

/** Switch between the day's queue (home) and the planning board, keeping branch and day. */
export default function ScheduleTabs({ active, branchId, date }: { active: "queue" | "plan"; branchId: string; date: string }) {
  const q = `?branchId=${branchId}&date=${date}`;
  return (
    <nav className="grid grid-cols-2 gap-1 rounded-xl p-1" style={{ background: "#F5EBE4" }} aria-label="มุมมองตาราง">
      {([["queue", "คิวของวัน", `/admin/m${q}`], ["plan", "ดูช่วงว่าง", `/admin/m/plan${q}`]] as const).map(([k, label, href]) => (
        <Link key={k} href={href} prefetch={false} aria-current={active === k ? "page" : undefined}
          className="rounded-lg py-2 text-center text-sm"
          style={active === k
            ? { background: "white", color: "#8B1D24", fontWeight: 700, boxShadow: "0 1px 3px rgba(0,0,0,.12)" }
            : { color: "#3B2A24", fontWeight: 500 }}>
          {label}
        </Link>
      ))}
    </nav>
  );
}
