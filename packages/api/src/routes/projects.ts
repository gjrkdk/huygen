import { OpenAPIHono, createRoute, z } from "@hono/zod-openapi";
import { addProject, changeProjectRate, currencies, listProjects, type Database } from "@huygen/domain";
import type { ApiEnv } from "../env";
import { Problem, json, unauthenticated } from "../schemas";

const Money = z
  .object({
    amount: z.number().openapi({ description: "In cents, a whole number of at least 0", example: 9550 }),
    currency: z.enum(currencies).openapi({ description: "ISO 4217 code", example: "EUR" }),
  })
  .openapi("Money");

const NewProject = z
  .object({
    clientId: z.string().openapi({ format: "uuid" }),
    name: z.string().openapi({ example: "Website" }),
    hourlyRate: Money,
  })
  .openapi("NewProject");

const Project = z
  .object({
    id: z.uuid(),
    name: z.string().openapi({ example: "Website" }),
    client: z.object({ id: z.uuid(), name: z.string().openapi({ example: "Acme" }) }),
    hourlyRate: Money,
  })
  .openapi("Project");

const ProjectChange = z.object({ hourlyRate: Money }).openapi("ProjectChange");

const list = createRoute({
  method: "get",
  path: "/v1/projects",
  summary: "List the projects of the workspace, by name, each with its client",
  responses: {
    200: { description: "The projects", content: json(z.object({ projects: z.array(Project) })) },
    ...unauthenticated,
  },
});

const add = createRoute({
  method: "post",
  path: "/v1/projects",
  summary: "Add a project for a client of the workspace",
  request: { body: { content: json(NewProject), required: true } },
  responses: {
    201: { description: "The project was added", content: json(Project) },
    422: { description: "The project has no name or client, or an invalid hourly rate", content: json(Problem) },
    ...unauthenticated,
  },
});

const change = createRoute({
  method: "patch",
  path: "/v1/projects/{id}",
  summary: "Change the hourly rate of a project",
  request: {
    params: z.object({ id: z.string().openapi({ format: "uuid" }) }),
    body: { content: json(ProjectChange), required: true },
  },
  responses: {
    200: { description: "The project with its new hourly rate", content: json(Project) },
    404: { description: "The workspace has no such project", content: json(Problem) },
    422: { description: "The hourly rate is invalid", content: json(Problem) },
    ...unauthenticated,
  },
});

export function projectRoutes(database: Database) {
  return new OpenAPIHono<ApiEnv>()
    .openapi(list, async (c) => {
      return c.json({ projects: await listProjects(database, c.get("actor")) }, 200);
    })
    .openapi(add, async (c) => {
      return c.json(await addProject(database, c.get("actor"), c.req.valid("json")), 201);
    })
    .openapi(change, async (c) => {
      const { hourlyRate } = c.req.valid("json");
      return c.json(await changeProjectRate(database, c.get("actor"), c.req.valid("param").id, hourlyRate), 200);
    });
}
