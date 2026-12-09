import { createRoute, z } from "@hono/zod-openapi";
import { addProject, changeProjectRate, changeProjectTasks, listProjects, type Database } from "@huygen/domain";
import { createRouter } from "../router";
import { Money, Problem, Task, invalidInput, json, unauthenticated } from "../schemas";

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
    tasks: z.array(Task).openapi({ description: "The tasks available on the project, by name" }),
  })
  .openapi("Project");

const ProjectChange = z.object({ hourlyRate: Money }).openapi("ProjectChange");

const ProjectTasks = z
  .object({ taskIds: z.array(z.string().openapi({ format: "uuid" })) })
  .openapi("ProjectTasks");

const projectId = z.object({ id: z.string().openapi({ format: "uuid" }) });

const projectNotFound = {
  404: { description: "The workspace has no such project", content: json(Problem) },
} as const;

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

const change = createRoute({
  method: "patch",
  path: "/v1/projects/{id}",
  summary: "Change the hourly rate of a project",
  request: {
    params: projectId,
    body: { content: json(ProjectChange), required: true },
  },
  responses: {
    200: { description: "The project with its new hourly rate", content: json(Project) },
    ...projectNotFound,
    ...invalidInput,
    ...unauthenticated,
  },
});

const changeTasks = createRoute({
  method: "put",
  path: "/v1/projects/{id}/tasks",
  summary: "Choose which tasks of the workspace are available on a project; replaces the current choice",
  request: { params: projectId, body: { content: json(ProjectTasks), required: true } },
  responses: {
    200: { description: "The project with its available tasks", content: json(Project) },
    ...projectNotFound,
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
    .openapi(change, async (c) => {
      const { hourlyRate } = c.req.valid("json");
      return c.json(await changeProjectRate(database, c.get("actor"), c.req.valid("param").id, hourlyRate), 200);
    })
    .openapi(changeTasks, async (c) => {
      const { taskIds } = c.req.valid("json");
      return c.json(await changeProjectTasks(database, c.get("actor"), c.req.valid("param").id, taskIds), 200);
    });
}
