import type { Actor } from "@huygen/domain";

export interface ApiEnv {
  Variables: { actor: Actor };
}
