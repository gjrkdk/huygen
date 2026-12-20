import "server-only";
import { headers } from "next/headers";
import { calendarTextsFor } from "./calendar-texts";

export async function calendarTexts(cameBack?: Parameters<typeof calendarTextsFor>[1]) {
  return calendarTextsFor((await headers()).get("accept-language"), cameBack);
}
