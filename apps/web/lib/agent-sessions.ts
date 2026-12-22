import "server-only";
import { headers } from "next/headers";
import { agentSessionTextsFor } from "./agent-session-texts";

export async function agentSessionTexts() {
  return agentSessionTextsFor((await headers()).get("accept-language"));
}
