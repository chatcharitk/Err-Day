import StaffProfilePage, { type StaffProfileProps } from "@/components/staff/StaffProfilePage";

export const dynamic = "force-dynamic";
export const metadata = { title: "ข้อมูลพนักงาน — err.day" };

export default function Page(props: StaffProfileProps) {
  return <div className="px-8 py-6 max-w-6xl"><StaffProfilePage {...props} basePath="/admin/staff" /></div>;
}
