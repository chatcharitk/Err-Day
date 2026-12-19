"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import NotificationBell from "@/components/NotificationBell";
import { ArrowLeft, LogOut, Search, Smartphone } from "lucide-react";
import { useRouter } from "next/navigation";
import { ADMIN_MENU, isActiveItem } from "./admin-nav";

const PRIMARY = "#8B1D24", TEXT = "#3B2A24", MUTED = "#765D50", BORDER = "#E8D8CC", ACTIVE_BG = "#FBE9E6";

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
      style={{ backgroundColor: "white", borderRight: `1px solid ${BORDER}` }}
    >
      {/* Branding */}
      <div className="px-5 py-5" style={{ borderBottom: `1px solid ${BORDER}` }}>
        <div className="flex items-start justify-between">
          {/* The tight-cropped logo artwork, tinted the logo's red (logo.jpg has a wide white margin) */}
          <span role="img" aria-label="err.day" className="block"
            style={{ width: 122, height: 34, background: "#A41418", mask: "url(/brand/logo-white.png) center / contain no-repeat" }} />
          <NotificationBell />
        </div>
        <Link href="/admin/search" prefetch={false}
          className="mt-4 flex items-center gap-2 h-9 px-3 rounded-lg text-sm"
          style={pathname.startsWith("/admin/search") ? { background: ACTIVE_BG, color: PRIMARY } : { background: "#FDF8F3", border: `1px solid ${BORDER}`, color: MUTED }}>
          <Search className="w-4 h-4" /> ค้นหา
        </Link>
      </div>

      {/* Nav */}
      <nav className="flex-1 px-3 py-3 space-y-4">
        {groups.map(group => (
          <div key={group.title}>
            <p className="px-2 mb-1 text-xs" style={{ color: MUTED }}>{group.title}</p>
            {group.items.map(item => {
              const active = isActiveItem(item, pathname);
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  prefetch={false}
                  aria-current={active ? "page" : undefined}
                  className={`flex items-center gap-3 px-2 h-9 rounded-lg text-sm transition-colors ${active ? "font-semibold" : "hover:bg-[#FDF8F3]"}`}
                  style={active ? { backgroundColor: ACTIVE_BG, color: PRIMARY } : { color: TEXT }}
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
      <div className="px-5 py-4 space-y-2" style={{ borderTop: `1px solid ${BORDER}` }}>
        {name && (
          <p className="text-xs mb-1" style={{ color: TEXT }}>
            <span style={{ color: MUTED }}>เข้าสู่ระบบในชื่อ </span>
            <span className="font-medium">{name}</span>
          </p>
        )}
        <Link
          href="/admin/m"
          className="flex items-center gap-1.5 text-xs transition-colors hover:opacity-80"
          style={{ color: MUTED }}
        >
          <Smartphone className="w-3 h-3" />
          มุมมองมือถือ
        </Link>
        <button
          onClick={handleLogout}
          className="flex items-center gap-1.5 text-xs transition-colors hover:opacity-80 w-full"
          style={{ color: MUTED }}
        >
          <LogOut className="w-3 h-3" />
          ออกจากระบบ
        </button>
        <Link
          href="/"
          className="flex items-center gap-1.5 text-xs transition-colors hover:opacity-80"
          style={{ color: MUTED }}
        >
          <ArrowLeft className="w-3 h-3" />
          ดูหน้าลูกค้า
        </Link>
      </div>
    </aside>
  );
}
