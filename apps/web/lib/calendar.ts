import "server-only";
import { headers } from "next/headers";
import { calendarTextsFor } from "./calendar-texts";

export async function calendarTexts(error?: string | string[] | undefined) {
  return calendarTextsFor((await headers()).get("accept-language"), error);
}
