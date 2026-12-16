"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { localDateOf } from "@/lib/local-date";

export function LocalWeekRedirect({ person }: { person?: string | undefined }) {
  const router = useRouter();
  useEffect(() => {
    router.replace(`/time/week?date=${localDateOf(new Date())}${person ? `&person=${encodeURIComponent(person)}` : ""}`);
  }, [router, person]);
  return (
    <main className="mx-auto flex max-w-5xl flex-col gap-8 px-6 py-12">
      <p className="text-sm text-stone-500">Loading week</p>
    </main>
  );
}
