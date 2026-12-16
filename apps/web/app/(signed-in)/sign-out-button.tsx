"use client";

import { useRouter } from "next/navigation";
import { browserClient } from "@/lib/browser-api";

export function SignOutButton({ then = "/sign-in" }: { then?: string }) {
  const router = useRouter();

  async function signOut() {
    await browserClient().v1["sign-out"].$post();
    router.replace(then);
    router.refresh();
  }

  return (
    <button type="button" onClick={signOut} className="rounded-md px-2 py-1 text-stone-600 hover:bg-stone-200 hover:text-stone-900">
      Sign out
    </button>
  );
}
