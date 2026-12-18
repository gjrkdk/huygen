import "server-only";
import { hostedFrom } from "@huygen/api";

export function isHosted() {
  return hostedFrom(process.env);
}
