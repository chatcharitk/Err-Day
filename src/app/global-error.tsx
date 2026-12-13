"use client";

import PageCrash from "@/components/PageCrash";

// Replaces the root layout when the layout itself crashes, so it needs its own <html>.
export default function GlobalError({ error }: { error: Error & { digest?: string } }) {
  return (
    <html lang="th">
      <body style={{ margin: 0, fontFamily: "system-ui, sans-serif" }}>
        <PageCrash error={error} />
      </body>
    </html>
  );
}
