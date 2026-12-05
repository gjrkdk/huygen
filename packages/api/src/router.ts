import { OpenAPIHono } from "@hono/zod-openapi";
import { InvalidInput } from "@huygen/domain";
import type { ApiEnv } from "./env";
import { errorResponse } from "./errors";

export function createRouter() {
  return new OpenAPIHono<ApiEnv>({
    defaultHook: (result, c) => {
      if (result.success) return;
      const fields: Record<string, string> = {};
      for (const issue of result.error.issues) {
        const field = String(issue.path[0] ?? "body");
        fields[field] ??= issue.message;
      }
      return errorResponse(new InvalidInput(fields), c);
    },
  });
}
