import { z } from "@hono/zod-openapi";

export const Problem = z
  .object({ error: z.string().openapi({ example: "Sign in to continue." }) })
  .openapi("Problem");

export const unauthenticated = {
  401: { description: "There is no valid session", content: { "application/json": { schema: Problem } } },
} as const;

export const json = <T extends z.ZodType>(schema: T) => ({ "application/json": { schema } });
