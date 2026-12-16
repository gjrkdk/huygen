import type { Role } from "@huygen/db";
import { Forbidden } from "./forbidden";

const rank: Record<Role, number> = { member: 0, admin: 1, owner: 2 };

export function roleAllows(role: Role, required: Role) {
  return rank[role] >= rank[required];
}

export function seesRates(actor: { role: Role }) {
  return roleAllows(actor.role, "admin");
}

export function requireAdmin(actor: { role: Role }) {
  if (!roleAllows(actor.role, "admin")) throw new Forbidden();
}
