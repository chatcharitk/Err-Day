import StaffProfilePage, { type StaffProfileProps } from "@/components/staff/StaffProfilePage";

export const dynamic = "force-dynamic";
export const metadata = { title: "ข้อมูลพนักงาน — err.day" };

export default function Page(props: StaffProfileProps) {
  return <main className="min-h-screen px-4 pt-3 pb-20" style={{ background: "#FDF8F3" }}><StaffProfilePage {...props} basePath="/admin/m/staff" /></main>;
}
