export function formatMinutes(minutes: number) {
  return `${Math.trunc(minutes / 60)}:${String(minutes % 60).padStart(2, "0")}`;
}
