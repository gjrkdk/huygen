import { z, type OpenAPIHono } from "@hono/zod-openapi";
import { currencies } from "@huygen/domain";

export const Problem = z
  .object({ error: z.string().openapi({ example: "Sign in to continue." }) })
  .openapi("Problem");

export const unauthenticated = {
  401: { description: "There is no valid session", content: { "application/json": { schema: Problem } } },
} as const;

export const InvalidInput = z
  .object({
    error: z.string().openapi({ example: "Some fields are not filled in correctly." }),
    fields: z
      .record(z.string(), z.string())
      .openapi({ example: { companyName: "Enter the company name." } }),
  })
  .openapi("InvalidInput");

export function registerInvalidInput(registry: OpenAPIHono["openAPIRegistry"]) {
  registry.register("InvalidInput", InvalidInput);
  registry.registerComponent("responses", "InvalidInput", {
    description: "The input is invalid; a message per field that is not filled in correctly",
    content: { "application/json": { schema: { $ref: "#/components/schemas/InvalidInput" } } },
  });
}

export const invalidInput = {
  422: { $ref: "#/components/responses/InvalidInput" },
} as const;

export const forbidden = {
  403: { description: "The role of the session does not allow this", content: { "application/json": { schema: Problem } } },
} as const;

export const json = <T extends z.ZodType>(schema: T) => ({ "application/json": { schema } });

export const Money = z
  .object({
    amount: z.number().openapi({ description: "In cents, a whole number of at least 0", example: 9550 }),
    currency: z.enum(currencies).openapi({ description: "ISO 4217 code", example: "EUR" }),
  })
  .openapi("Money");

export const Task = z
  .object({
    id: z.uuid(),
    name: z.string().openapi({ example: "Development" }),
    billable: z.boolean().openapi({ description: "Whether time on this task is billable", example: true }),
    archived: z
      .boolean()
      .openapi({ description: "Whether the task is archived; then it can no longer be chosen for a time entry", example: false }),
  })
  .openapi("Task");
