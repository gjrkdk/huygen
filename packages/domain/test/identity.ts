import type { IdentityOptions } from "../src/identity/better-auth";

export const testIdentityOptions: IdentityOptions = { secret: "a-test-secret-that-is-long-enough-for-better-auth", signUp: "open" };

export function sessionHeaders(sessionCookies: string[]) {
  return new Headers({ cookie: sessionCookies.map((cookie) => cookie.split(";")[0]).join("; ") });
}
