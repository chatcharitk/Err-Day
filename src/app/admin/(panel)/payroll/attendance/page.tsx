import AttendanceLogView from "./AttendanceLogView";

export const dynamic = "force-dynamic";
export const metadata = { title: "เวลาเข้า–ออกเทียบกะ — err.day" };

export default function AttendancePage(props: {
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  return <AttendanceLogView searchParams={props.searchParams} basePath="/admin/payroll/attendance" />;
}
