import { createRoute, z } from "@hono/zod-openapi";
import { addTask, changeTask, listTasks, type Database } from "@huygen/domain";
import { createRouter } from "../router";
import { Problem, Task, invalidInput, json, unauthenticated } from "../schemas";

const NewTask = z
  .object({
    name: z.string().openapi({ example: "Development" }),
    billable: z.boolean().openapi({ example: true }),
  })
  .openapi("NewTask");

const TaskChange = NewTask.partial().openapi("TaskChange");

const list = createRoute({
  method: "get",
  path: "/v1/tasks",
  summary: "List the tasks of the workspace, by name",
  responses: {
    200: { description: "The tasks", content: json(z.object({ tasks: z.array(Task) })) },
    ...unauthenticated,
  },
});

const add = createRoute({
  method: "post",
  path: "/v1/tasks",
  summary: "Add a task to the workspace",
  request: { body: { content: json(NewTask), required: true } },
  responses: {
    201: { description: "The task was added", content: json(Task) },
    ...invalidInput,
    ...unauthenticated,
  },
});

const change = createRoute({
  method: "patch",
  path: "/v1/tasks/{id}",
  summary: "Rename a task or change whether it is billable",
  request: {
    params: z.object({ id: z.string().openapi({ format: "uuid" }) }),
    body: { content: json(TaskChange), required: true },
  },
  responses: {
    200: { description: "The changed task", content: json(Task) },
    404: { description: "The workspace has no such task", content: json(Problem) },
    ...invalidInput,
    ...unauthenticated,
  },
});

export function taskRoutes(database: Database) {
  return createRouter()
    .openapi(list, async (c) => {
      return c.json({ tasks: await listTasks(database, c.get("actor")) }, 200);
    })
    .openapi(add, async (c) => {
      return c.json(await addTask(database, c.get("actor"), c.req.valid("json")), 201);
    })
    .openapi(change, async (c) => {
      return c.json(await changeTask(database, c.get("actor"), c.req.valid("param").id, c.req.valid("json")), 200);
    });
}
