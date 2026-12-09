import "server-only";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { askedPathHeader, withReturnPath } from "./return-path";

export async function redirectToSignIn(): Promise<never> {
  redirect(withReturnPath("/sign-in", (await headers()).get(askedPathHeader)));
}
