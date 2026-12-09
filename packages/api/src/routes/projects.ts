import { createRoute, z } from "@hono/zod-openapi";
import { addProject, addProjectRate, listProjects, type Database } from "@huygen/domain";
import { createRouter } from "../router";
import { Money, Problem, invalidInput, json, unauthenticated } from "../schemas";

const NewProject = z
  .object({
    clientId: z.string().openapi({ format: "uuid" }),
    name: z.string().openapi({ example: "Website" }),
    hourlyRate: Money,
  })
  .openapi("NewProject");

const startsOn = z.string().openapi({ description: "A calendar date as YYYY-MM-DD", example: "2026-12-01" });

const ProjectRate = z.object({ hourlyRate: Money, startsOn }).openapi("ProjectRate");

const Project = z
  .object({
    id: z.uuid(),
    name: z.string().openapi({ example: "Website" }),
    client: z.object({ id: z.uuid(), name: z.string().openapi({ example: "Acme" }) }),
    hourlyRate: Money.openapi({ description: "The rate valid today" }),
    rates: z.array(ProjectRate).openapi({ description: "Every rate of the project, the latest start date first" }),
  })
  .openapi("Project");

const NewProjectRate = z
  .object({
    hourlyRate: Money,
    startsOn: startsOn.optional().openapi({ description: "A calendar date as YYYY-MM-DD; today when left out" }),
  })
  .openapi("NewProjectRate");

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
    ...invalidInput,
    ...unauthenticated,
  },
});

const addRate = createRoute({
  method: "post",
  path: "/v1/projects/{id}/rates",
  summary:
    "Give a project a new hourly rate from a start date on. Entries of the project from that date on that are not on an invoice and not covered by a later rate get the new rate. A rate with the same start date is replaced.",
  request: {
    params: z.object({ id: z.string().openapi({ format: "uuid" }) }),
    body: { content: json(NewProjectRate), required: true },
  },
  responses: {
    201: { description: "The project with its new rate", content: json(Project) },
    404: { description: "The workspace has no such project", content: json(Problem) },
    ...invalidInput,
    ...unauthenticated,
  },
});

export function projectRoutes(database: Database) {
  return createRouter()
    .openapi(list, async (c) => {
      return c.json({ projects: await listProjects(database, c.get("actor")) }, 200);
    })
    .openapi(add, async (c) => {
      return c.json(await addProject(database, c.get("actor"), c.req.valid("json")), 201);
    })
    .openapi(addRate, async (c) => {
      return c.json(await addProjectRate(database, c.get("actor"), c.req.valid("param").id, c.req.valid("json")), 201);
    });
}
