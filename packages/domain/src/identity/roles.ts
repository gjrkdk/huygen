import { invitableRoles, type InvitableRole, type Role } from "@huygen/db";
import { rejectInvalid } from "../invalid-input";

const rank: Record<Role, number> = { member: 0, admin: 1, owner: 2 };

export function roleAllows(role: Role, required: Role) {
  return rank[role] >= rank[required];
}

export function isAdmin(actor: { role: Role }) {
  return roleAllows(actor.role, "admin");
}

export const noInvitableRole = "Choose admin or member.";

export function isInvitableRole(role: string): role is InvitableRole {
  return (invitableRoles as readonly string[]).includes(role);
}

export function validatedRole(role: InvitableRole) {
  rejectInvalid<"role">({ role: isInvitableRole(role) ? undefined : noInvitableRole });
  return role;
}
