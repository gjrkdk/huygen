import "server-only";
import { headers } from "next/headers";
import { machineTextsFor } from "./machine-texts";

export async function machineTexts() {
  return machineTextsFor((await headers()).get("accept-language"));
}
