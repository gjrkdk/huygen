import { useSyncExternalStore } from "react";

export function localDateOf(moment: Date) {
  const month = String(moment.getMonth() + 1).padStart(2, "0");
  const day = String(moment.getDate()).padStart(2, "0");
  return `${moment.getFullYear()}-${month}-${day}`;
}

export function timeZoneHere() {
  return Intl.DateTimeFormat().resolvedOptions().timeZone;
}

export function neverChanges() {
  return () => {};
}

export function useLocalToday() {
  return useSyncExternalStore(
    neverChanges,
    () => localDateOf(new Date()),
    () => "",
  );
}
