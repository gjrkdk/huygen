import "server-only";
import { serverClient } from "./api";

export async function signUpIsOpen() {
  const response = await (await serverClient()).v1["sign-up"].$get();
  if (!response.ok) return true;
  return (await response.json()).open;
}
