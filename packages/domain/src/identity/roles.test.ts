import { describe, expect, it } from "vitest";
import { roleAllows } from "./roles";

describe("roleAllows", () => {
  it.each([
    ["owner", "owner", true],
    ["owner", "admin", true],
    ["owner", "member", true],
    ["admin", "owner", false],
    ["admin", "member", true],
    ["member", "admin", false],
    ["member", "member", true],
  ] as const)("a %s doing what requires a %s: %s", (role, required, allowed) => {
    expect(roleAllows(role, required)).toBe(allowed);
  });
});
