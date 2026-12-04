export { createDatabase, roles, type Database, type Role } from "@huygen/db";
export { isVatRate } from "./billing/vat-rate";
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
export {
  getWorkspaceSettings,
  updateWorkspaceSettings,
  type WorkspaceSettings,
  type WorkspaceSettingsInput,
} from "./identity/workspace-settings";
export { getStatus } from "./system/get-status";
