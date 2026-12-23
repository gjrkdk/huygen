import "server-only";
import { headers } from "next/headers";
import { calendarLinkTextsFor } from "./calendar-link-texts";
import { calendarTextsFor } from "./calendar-texts";

export async function calendarTexts(cameBack?: Parameters<typeof calendarTextsFor>[1]) {
  return calendarTextsFor((await headers()).get("accept-language"), cameBack);
}

export async function calendarLinkTexts() {
  return calendarLinkTextsFor((await headers()).get("accept-language"));
}
