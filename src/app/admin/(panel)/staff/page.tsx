import { redirect } from "next/navigation";
import { getCurrentAdmin } from "@/lib/admin-auth";
import { staffOverview } from "@/lib/staff-profile";
import StaffOverview from "@/components/staff/StaffOverview";

// Shows who is at work right now.
export const dynamic = "force-dynamic";
export const metadata = { title: "พนักงาน — err.day" };

export default async function StaffPage({
  searchParams,
}: {
  searchParams: Promise<{ branchId?: string }>;
}) {
  const me = await getCurrentAdmin();
  if (!me) redirect("/admin/login");
  const { branchId } = await searchParams;

  return (
    <div className="px-8 py-8 max-w-6xl">
      <h1 className="text-2xl font-semibold mb-5" style={{ color: "#3B2A24" }}>พนักงาน</h1>
      <StaffOverview {...await staffOverview(me.role === "OWNER")} basePath="/admin/staff" initialBranch={branchId} />
    </div>
  );
}
