import { fileURLToPath } from "node:url";
import { createApi } from "./index";

export const openApiPath = fileURLToPath(new URL("../openapi.json", import.meta.url));

const neverConnectedDatabaseUrl = "postgres://localhost/openapi";

export function openApiDocument() {
  return createApi({ databaseUrl: neverConnectedDatabaseUrl }).getOpenAPI31Document({
    openapi: "3.1.0",
    info: { title: "Huygen API", version: "1" },
  });
}
