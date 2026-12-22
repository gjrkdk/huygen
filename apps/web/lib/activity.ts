import "server-only";
import { headers } from "next/headers";
import { activityTextsFor } from "./activity-texts";

export async function activityTexts() {
  return activityTextsFor((await headers()).get("accept-language"));
}
