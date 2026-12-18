import Link from "next/link";
import { redirect } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { getCurrentAdmin } from "@/lib/admin-auth";
import { staffOverview } from "@/lib/staff-profile";
import StaffOverview from "@/components/staff/StaffOverview";

// Shows who is at work right now.
export const dynamic = "force-dynamic";
export const metadata = { title: "พนักงาน — err.day" };

export default async function MobileStaffPage({
  searchParams,
}: {
  searchParams: Promise<{ branchId?: string }>;
}) {
  const me = await getCurrentAdmin();
  if (!me) redirect("/admin/login");
  const { branchId } = await searchParams;
  return (
    <main className="min-h-screen pb-20" style={{ background: "#FDF8F3" }}>
      <header className="sticky top-0 z-20 bg-white px-4 py-3 flex items-center gap-2 mb-4" style={{ borderBottom: "1px solid #E8D8CC", color: "#3B2A24" }}>
        <Link href="/admin/m" aria-label="กลับ" className="w-9 h-9 rounded-full flex items-center justify-center"><ArrowLeft size={18} /></Link>
        <h1 className="text-base font-semibold">พนักงาน</h1>
      </header>
      <div className="px-4">
        <StaffOverview {...await staffOverview(me.role === "OWNER")} basePath="/admin/m/staff" initialBranch={branchId} />
      </div>
    </main>
  );
}
