"use client";

import PageCrash from "@/components/PageCrash";

export default function Error({ error }: { error: Error & { digest?: string } }) {
  return <PageCrash error={error} />;
}
