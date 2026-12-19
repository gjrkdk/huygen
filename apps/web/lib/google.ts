import "server-only";
import { headers } from "next/headers";
import { serverClient } from "./api";
import { googleTextsFor } from "./google-texts";

export async function googleIsOn() {
  const response = await (await serverClient()).v1["sign-in"].providers.$get();
  if (!response.ok) throw new Error(`Huygen could not tell which sign in providers are on: ${response.status}`);
  return (await response.json()).providers.includes("google");
}

export async function googleTexts(error: string | string[] | undefined) {
  return googleTextsFor((await headers()).get("accept-language"), error);
}
