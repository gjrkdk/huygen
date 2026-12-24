"use client";

import { useSyncExternalStore } from "react";
import { neverChanges } from "./local-date";

export function LocalMoment({ at, locale }: { at: string; locale: string }) {
  return useSyncExternalStore(
    neverChanges,
    () => new Date(at).toLocaleString(locale, { dateStyle: "medium", timeStyle: "short" }),
    () => "",
  );
}
