import "server-only";
import { headers } from "next/headers";
import { activityConnectionTextsFor } from "./activity-connection-texts";
import { activityTextsFor } from "./activity-texts";

export async function activityTexts() {
  return activityTextsFor((await headers()).get("accept-language"));
}

export async function activityConnectionTexts(cameBack: Parameters<typeof activityConnectionTextsFor>[1]) {
  return activityConnectionTextsFor((await headers()).get("accept-language"), cameBack);
}
