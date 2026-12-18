import "server-only";
import { serverClient } from "./api";

export async function passwordResetIsAvailable() {
  const response = await (await serverClient()).v1["password-reset"].$get();
  if (!response.ok) throw new Error(`Huygen could not tell whether a password can be reset: ${response.status}`);
  return (await response.json()).available;
}
