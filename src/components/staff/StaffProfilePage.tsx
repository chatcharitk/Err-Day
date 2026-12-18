import { notFound, redirect } from "next/navigation";
import { getCurrentAdmin } from "@/lib/admin-auth";
import { bangkokTodayStr } from "@/lib/payroll";
import { staffProfile } from "@/lib/staff-profile";
import StaffProfile from "./StaffProfile";

export interface StaffProfileProps {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ month?: string }>;
}

/** Shared by /admin/staff/[id] and /admin/m/staff/[id]. Pay is owner-only. */
export default async function StaffProfilePage({ params, searchParams, basePath }: StaffProfileProps & { basePath: string }) {
  const me = await getCurrentAdmin();
  if (!me) redirect("/admin/login");
  const [{ id }, { month }] = await Promise.all([params, searchParams]);
  const ok = month && /^20\d{2}-(0[1-9]|1[0-2])$/.test(month);
  const data = await staffProfile(id, ok ? month : bangkokTodayStr().slice(0, 7), me.role === "OWNER");
  if (!data) notFound();
  return <StaffProfile data={data} basePath={basePath} />;
}
