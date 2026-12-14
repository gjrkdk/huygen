"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { localDateOf } from "@/lib/local-date";

export function LocalTodayRedirect({ path, loadingMessage }: { path: string; loadingMessage: string }) {
  const router = useRouter();
  useEffect(() => {
    router.replace(`${path}${path.includes("?") ? "&" : "?"}today=${localDateOf(new Date())}`);
  }, [router, path]);
  return (
    <main className="mx-auto flex max-w-3xl flex-col gap-8 px-6 py-12">
      <p className="text-sm text-stone-500">{loadingMessage}</p>
    </main>
  );
}
