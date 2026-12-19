import "server-only";
import { stripeConfigurationFrom } from "@huygen/api";

export function hasBilling() {
  return stripeConfigurationFrom(process.env) !== null;
}
