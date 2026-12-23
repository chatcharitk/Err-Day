import { redirect } from "next/navigation";
import { getCurrentAdmin } from "@/lib/admin-auth";
import RefreshAfterChange from "@/components/admin/RefreshAfterChange";

export const metadata = { title: "Mobile Admin — err.day" };

/**
 * Mobile-admin layout. No sidebar; page-level top-nav handles its own header.
 * proxy.ts already checks the session on every request; this is a second lock,
 * like the desktop layout's, and is answered from memory most of the time.
 */
export default async function MobileAdminLayout({ children }: { children: React.ReactNode }) {
  if (!await getCurrentAdmin()) redirect("/admin/login");

  return (
    <div className="min-h-screen" style={{ background: "#FDF7F2" }}>
      <div className="max-w-md mx-auto min-h-screen relative bg-white" style={{ boxShadow: "0 0 24px rgba(0,0,0,0.06)" }}>
        <RefreshAfterChange />
        {children}
      </div>
    </div>
  );
}
