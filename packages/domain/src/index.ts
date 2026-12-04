export { createDatabase, roles, type Database, type Role } from "@huygen/db";
export type { IdentityOptions } from "./identity/better-auth";
export { getWorkspace } from "./identity/get-workspace";
export {
  createIdentity,
  EmailTaken,
  Forbidden,
  InvalidCredentials,
  Unauthenticated,
  type Actor,
  type Credentials,
  type Identity,
  type SignedIn,
} from "./identity/identity";
export { getStatus } from "./system/get-status";
