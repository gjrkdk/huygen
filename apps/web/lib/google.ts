import "server-only";
import { googleSignInProblem } from "@huygen/api";
import { serverClient } from "./api";

export async function googleIsOn() {
  const response = await (await serverClient()).v1["sign-in"].providers.$get();
  if (!response.ok) throw new Error(`Huygen could not tell which sign in providers are on: ${response.status}`);
  return (await response.json()).providers.includes("google");
}

export function googleProblemOf(error: string | string[] | undefined) {
  return googleSignInProblem(typeof error === "string" ? error : undefined);
}
