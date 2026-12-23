import type { CalendarLinkRefusalReason } from "@huygen/api";
import type { CalendarLinkTexts } from "./calendar-link-texts";

export function calendarLinkRefusalOf(body: unknown, { refusals }: CalendarLinkTexts) {
  const reason = typeof body === "object" && body !== null && "reason" in body ? String(body.reason) : "";
  return Object.hasOwn(refusals, reason) ? refusals[reason as CalendarLinkRefusalReason] : null;
}
