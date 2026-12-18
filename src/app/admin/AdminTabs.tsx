"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { tabsFor } from "./admin-nav";

/** Tabs across pages that share one menu entry (see admin-nav). */
export default function AdminTabs({ owner }: { owner: boolean }) {
  const pathname = usePathname();
  const tabs = tabsFor(pathname, owner);
  if (!tabs.length) return null;
  return (
    <nav aria-label="หน้าย่อย" className="flex gap-6 px-8 bg-white overflow-x-auto print:hidden" style={{ borderBottom: "1px solid #E8D8CC" }}>
      {tabs.map(t => {
        const on = t.href === pathname;
        return (
          <Link key={t.href} href={t.href} prefetch={false} aria-current={on ? "page" : undefined}
            className="py-3.5 text-sm font-medium whitespace-nowrap -mb-px"
            style={{ color: on ? "#8B1D24" : "#765D50", borderBottom: `2px solid ${on ? "#8B1D24" : "transparent"}` }}>
            {t.label}
          </Link>
        );
      })}
    </nav>
  );
}
