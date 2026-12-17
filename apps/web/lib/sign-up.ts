import "server-only";
import { serverClient } from "./api";

export async function signUpIsOpen() {
  const response = await (await serverClient()).v1["sign-up"].$get();
  if (!response.ok) throw new Error(`Huygen could not tell whether sign up is open: ${response.status}`);
  return (await response.json()).open;
}
