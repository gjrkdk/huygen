import { clientHeader, createClient } from "@huygen/api/client";

export function browserClient() {
  return createClient(window.location.origin, { headers: { [clientHeader]: "web" } });
}
