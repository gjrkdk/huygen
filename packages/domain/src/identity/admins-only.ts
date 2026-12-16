import { Forbidden, type Actor } from "./identity";
import { roleAllows } from "./roles";

const refusals = {
  invoices: "Only the owner and admins work with invoices.",
  settings: "Only the owner and admins work with the workspace settings.",
  imports: "Only the owner and admins import.",
  team: "Only the owner and admins work with the team.",
} as const;

export type AdminArea = keyof typeof refusals;

export function refuseUnlessAdmin(actor: Pick<Actor, "role">, area: AdminArea) {
  if (!roleAllows(actor.role, "admin")) throw new Forbidden(refusals[area]);
}
