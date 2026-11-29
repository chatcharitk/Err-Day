import Link from "next/link";
import AttendanceLogView from "@/app/admin/(panel)/payroll/attendance/AttendanceLogView";

export const dynamic = "force-dynamic";
export const metadata = { title: "เวลาเข้า–ออกเทียบกะ — err.day" };

export default function MobileAttendancePage(props: {
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  return (
    <>
      <nav className="px-4 py-3 print:hidden">
        <Link href="/admin/m/payroll">← ค่าตอบแทนพนักงาน</Link>
      </nav>
      <AttendanceLogView searchParams={props.searchParams} basePath="/admin/m/payroll/attendance" />
    </>
  );
}
