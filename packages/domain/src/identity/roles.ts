import type { Role } from "@huygen/db";

const rank: Record<Role, number> = { member: 0, admin: 1, owner: 2 };

export function roleAllows(role: Role, required: Role) {
  return rank[role] >= rank[required];
}

export function isAdmin(actor: { role: Role }) {
  return roleAllows(actor.role, "admin");
}
