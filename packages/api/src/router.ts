import { OpenAPIHono } from "@hono/zod-openapi";
import type { ApiEnv } from "./env";
import { invalidInputStatus } from "./errors";

export function createRouter() {
  return new OpenAPIHono<ApiEnv>({
    defaultHook: (result, c) => {
      if (result.success) return;
      const fields: Record<string, string> = {};
      for (const issue of result.error.issues) {
        const field = issue.path.join(".") || "body";
        fields[field] ??= issue.message;
      }
      return c.json({ error: "Some fields are not filled in correctly.", fields }, invalidInputStatus);
    },
  });
}
