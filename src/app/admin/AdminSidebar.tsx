"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import BrandLogo from "@/components/BrandLogo";
import NotificationBell from "@/components/NotificationBell";
import { ArrowLeft, LogOut, Search, Smartphone } from "lucide-react";
import { useRouter } from "next/navigation";
import { ADMIN_MENU, isActiveItem } from "./admin-nav";

interface AdminSidebarProps {
  role?: "OWNER" | "ADMIN";
  name?: string;
}

export default function AdminSidebar({ role = "ADMIN", name }: AdminSidebarProps) {
  const pathname = usePathname();
  const router   = useRouter();
  const groups = ADMIN_MENU
    .map(g => ({ ...g, items: g.items.filter(m => !m.ownerOnly || role === "OWNER") }))
    .filter(g => g.items.length > 0);

  const handleLogout = async () => {
    await fetch("/api/admin/auth/logout", { method: "POST" });
    router.replace("/admin/login");
    router.refresh();
  };

  return (
    <aside
      className="w-56 h-screen overflow-y-auto flex-shrink-0 flex flex-col print:hidden"
      style={{ backgroundColor: "#3B2A24" }}
    >
      {/* Branding */}
      <div className="px-5 py-5" style={{ borderBottom: "1px solid rgba(255,255,255,0.08)" }}>
        <div className="flex items-start justify-between">
          <BrandLogo light size="lg" />
          <NotificationBell variant="dark" />
        </div>
        <Link href="/admin/search" prefetch={false}
          className="mt-4 flex items-center gap-2 h-9 px-3 rounded-lg text-sm"
          style={{ background: pathname.startsWith("/admin/search") ? "#8B1D24" : "rgba(255,255,255,0.08)", color: "rgba(255,255,255,0.75)" }}>
          <Search className="w-4 h-4" /> ค้นหา
        </Link>
      </div>

      {/* Nav */}
      <nav className="flex-1 px-3 py-3 space-y-4">
        {groups.map(group => (
          <div key={group.title}>
            <p className="px-2 mb-1 text-xs" style={{ color: "rgba(255,255,255,0.55)" }}>{group.title}</p>
            {group.items.map(item => {
              const active = isActiveItem(item, pathname);
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  prefetch={false}
                  aria-current={active ? "page" : undefined}
                  className={`flex items-center gap-3 px-2 h-9 rounded-lg text-sm transition-colors ${active ? "" : "hover:bg-white/5"}`}
                  style={active ? { backgroundColor: "#8B1D24", color: "white" } : { color: "rgba(255,255,255,0.8)" }}
                >
                  <item.icon className="w-4 h-4 flex-shrink-0" />
                  {item.label}
                </Link>
              );
            })}
          </div>
        ))}
      </nav>

      {/* Footer */}
      <div className="px-5 py-4 space-y-2" style={{ borderTop: "1px solid rgba(255,255,255,0.08)" }}>
        {name && (
          <p className="text-xs mb-1" style={{ color: "rgba(255,255,255,0.7)" }}>
            <span className="opacity-50">เข้าสู่ระบบในชื่อ </span>
            <span className="font-medium">{name}</span>
          </p>
        )}
        <Link
          href="/admin/m"
          className="flex items-center gap-1.5 text-xs transition-colors hover:opacity-80"
          style={{ color: "rgba(255,255,255,0.55)" }}
        >
          <Smartphone className="w-3 h-3" />
          มุมมองมือถือ
        </Link>
        <button
          onClick={handleLogout}
          className="flex items-center gap-1.5 text-xs transition-colors hover:opacity-80 w-full"
          style={{ color: "rgba(255,255,255,0.55)" }}
        >
          <LogOut className="w-3 h-3" />
          ออกจากระบบ
        </button>
        <Link
          href="/"
          className="flex items-center gap-1.5 text-xs transition-colors hover:opacity-80"
          style={{ color: "rgba(255,255,255,0.55)" }}
        >
          <ArrowLeft className="w-3 h-3" />
          ดูหน้าลูกค้า
        </Link>
      </div>
    </aside>
  );
}
