import { fileURLToPath } from "node:url";
import { createApi } from "./index";

export const openApiPath = fileURLToPath(new URL("../openapi.json", import.meta.url));

const neverConnectedDatabaseUrl = "postgres://localhost/openapi";

export function openApiDocument() {
  return createApi({ databaseUrl: neverConnectedDatabaseUrl }).getOpenAPI31Document({
    openapi: "3.1.0",
    info: {
      title: "Huygen API",
      version: "1",
      description:
        "On a server with billing, a workspace on the free plan that is above a limit of it is read only: every change answers 402 with a WorkspaceReadOnlyProblem, the PaidPlanNeeded response, until the owner upgrades or brings it back within the limits. Reading and exporting keep working, and so do removing members, deleting clients and projects that are not in use, leaving, undoing an import, connecting and revoking an app and deleting the workspace. GET /v1/workspace/read-only tells whether it is.",
    },
  });
}
