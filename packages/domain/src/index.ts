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
export {
  getWorkspaceSettings,
  updateWorkspaceSettings,
  type WorkspaceSettings,
  type WorkspaceSettingsInput,
} from "./identity/workspace-settings";
export { InvalidInput } from "./invalid-input";
export { getStatus } from "./system/get-status";
export { addClient, type NewClient } from "./tracking/add-client";
export { InvalidClient } from "./tracking/invalid-client";
export { listClients } from "./tracking/list-clients";
