import { Forbidden, type Actor } from "./identity";
import { isAdmin } from "./roles";

const refusals = {
  invoices: "Only the owner and admins work with invoices.",
  settings: "Only the owner and admins work with the workspace settings.",
  imports: "Only the owner and admins import.",
  team: "Only the owner and admins work with the team.",
  clients: "Only the owner and admins add or change clients.",
  projects: "Only the owner and admins add or change projects and their rates.",
  tasks: "Only the owner and admins add or change tasks.",
  time: "Only the owner and admins work with the time of others.",
  plan: "Only the owner and admins see the plan.",
} as const;

export type AdminArea = keyof typeof refusals;

export function refuseUnlessAdmin(actor: Pick<Actor, "role">, area: AdminArea) {
  if (!isAdmin(actor)) throw new Forbidden(refusals[area]);
}
