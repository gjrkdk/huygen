"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { localDateOf } from "@/lib/local-date";

export function LocalWeekRedirect() {
  const router = useRouter();
  useEffect(() => {
    router.replace(`/time/week?date=${localDateOf(new Date())}`);
  }, [router]);
  return null;
}
