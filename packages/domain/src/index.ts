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
export { addProject, type NewProject } from "./tracking/add-project";
export { changeProjectRate } from "./tracking/change-project-rate";
export { InvalidProject } from "./tracking/invalid-project";
export { listProjects } from "./tracking/list-projects";
export { ProjectNotFound } from "./tracking/project-not-found";
export { currencies, type Money, type Project } from "./tracking/project";
export { addTimeEntry, type NewTimeEntry } from "./tracking/add-time-entry";
export { changeTimeEntry } from "./tracking/change-time-entry";
export { deleteTimeEntry } from "./tracking/delete-time-entry";
export { InvalidTimeEntry } from "./tracking/invalid-time-entry";
export { listTimeEntries, type Day } from "./tracking/list-time-entries";
export { TimeEntryNotFound } from "./tracking/time-entry-not-found";
export type { TimeEntry, TimeEntryDetails } from "./tracking/time-entry";
