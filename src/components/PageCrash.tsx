"use client";

import { useEffect } from "react";

const RELOAD_KEY = "errday_stale_reload_at";
const RELOAD_GAP_MS = 60_000;

/** A tab left open across a deploy asks for a JS file the new version no longer has. */
function isStaleTab(error: Error): boolean {
  return error.name === "ChunkLoadError" || /Failed to load chunk|Loading chunk .+ failed/i.test(error.message);
}

/** Reload at most once a minute, so a file that is really missing can't loop. */
function reloadOnce(): boolean {
  try {
    const last = Number(sessionStorage.getItem(RELOAD_KEY) ?? 0);
    if (Date.now() - last < RELOAD_GAP_MS) return false;
    sessionStorage.setItem(RELOAD_KEY, String(Date.now()));
  } catch {
    return false; // can't remember having reloaded → leave it to the button
  }
  window.location.reload();
  return true;
}

/**
 * What error.tsx / global-error.tsx show when a page crashes in the browser.
 * Inline styles only: global-error renders without the root layout's CSS.
 */
export default function PageCrash({ error }: { error: Error & { digest?: string } }) {
  useEffect(() => {
    // Browser crashes never reach the server logs by themselves.
    try {
      navigator.sendBeacon("/api/client-error", JSON.stringify({
        name: error.name, message: error.message, digest: error.digest, path: window.location.pathname,
      }));
    } catch { /* reporting must never get in the way */ }
    if (isStaleTab(error)) reloadOnce();
  }, [error]);

  return (
    <div style={{ minHeight: "100vh", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 10, padding: 24, textAlign: "center", background: "#FDF8F3", color: "#3B2A24" }}>
      <p style={{ margin: 0, fontSize: 18, fontWeight: 600 }}>หน้านี้โหลดไม่สำเร็จ</p>
      <p style={{ margin: 0, fontSize: 14, color: "#A08070" }}>แตะโหลดใหม่เพื่อใช้งานต่อ · Please reload</p>
      <button
        type="button"
        onClick={() => window.location.reload()}
        style={{ marginTop: 8, padding: "12px 28px", border: 0, borderRadius: 12, background: "#8B1D24", color: "white", fontSize: 15, fontWeight: 600 }}
      >
        โหลดใหม่ / Reload
      </button>
    </div>
  );
}
