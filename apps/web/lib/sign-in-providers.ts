import "server-only";
import { headers } from "next/headers";
import { serverClient } from "./api";
import { signInProviderTextsFor, type CameBack } from "./sign-in-provider-texts";

export async function signInProvidersOn() {
  const response = await (await serverClient()).v1["sign-in"].providers.$get();
  if (!response.ok) throw new Error(`Huygen could not tell which sign in providers are on: ${response.status}`);
  return (await response.json()).providers;
}

export async function signInProviderTexts(cameBack: CameBack) {
  return signInProviderTextsFor((await headers()).get("accept-language"), cameBack);
}
