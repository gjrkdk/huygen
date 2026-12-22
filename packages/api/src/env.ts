import type { Actor, ReportingMachine } from "@huygen/domain";

export interface ApiEnv {
  Variables: { actor: Actor; machine: ReportingMachine };
}
