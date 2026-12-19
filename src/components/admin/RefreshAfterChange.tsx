"use client";

import { useEffect } from "react";
import { usePathname, useRouter } from "next/navigation";

const EVENT = "errday:booking-changed";
/** Counts saves; `seen` = the count each page's data was last loaded at. */
let version = 0;
const seen = new Map<string, number>();

/** Call after saving a booking. `from` = the page's pathname when the save began. */
export function bookingChanged(from: string) {
  version++;
  seen.set(from, version); // that page already shows its own change
  window.dispatchEvent(new Event(EVENT));
}

/**
 * Going back shows the list Next.js remembered from before the edit, so a
 * booking just paid still looked unpaid until a manual refresh. This reloads
 * any page that was loaded before the latest save — also when the save only
 * finishes after leaving, or when other pages were opened in between.
 */
export default function RefreshAfterChange() {
  const pathname = usePathname();
  const router = useRouter();
  useEffect(() => {
    const check = () => {
      const loadedAt = seen.get(pathname);
      seen.set(pathname, version);
      if (loadedAt !== undefined && loadedAt < version) router.refresh();
    };
    check();
    window.addEventListener(EVENT, check);
    return () => window.removeEventListener(EVENT, check);
  }, [pathname, router]);
  return null;
}
