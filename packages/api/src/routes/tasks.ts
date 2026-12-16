import { createRoute, z } from "@hono/zod-openapi";
import { addTask, archiveTask, changeTask, deleteTask, listTasks, unarchiveTask, type Database } from "@huygen/domain";
import { createRouter } from "../router";
import { Problem, Task, forbidden, invalidInput, json, unauthenticated } from "../schemas";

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
  summary: "List the tasks of the workspace by name, the archived ones last",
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
    ...forbidden,
    ...unauthenticated,
  },
});

const taskId = z.object({ id: z.string().openapi({ format: "uuid" }) });

const notFound = {
  404: { description: "The workspace has no such task", content: json(Problem) },
} as const;

const change = createRoute({
  method: "patch",
  path: "/v1/tasks/{id}",
  summary: "Rename a task or change whether it is billable",
  request: {
    params: taskId,
    body: { content: json(TaskChange), required: true },
  },
  responses: {
    200: { description: "The changed task", content: json(Task) },
    ...notFound,
    ...invalidInput,
    ...forbidden,
    ...unauthenticated,
  },
});

const archive = createRoute({
  method: "post",
  path: "/v1/tasks/{id}/archive",
  summary: "Archive a task, so it can no longer be chosen for a time entry; entries that have it keep it",
  request: { params: taskId },
  responses: {
    200: { description: "The archived task", content: json(Task) },
    ...notFound,
    ...forbidden,
    ...unauthenticated,
  },
});

const unarchive = createRoute({
  method: "post",
  path: "/v1/tasks/{id}/unarchive",
  summary: "Unarchive a task, so it can be chosen again",
  request: { params: taskId },
  responses: {
    200: { description: "The unarchived task", content: json(Task) },
    ...notFound,
    ...forbidden,
    ...unauthenticated,
  },
});

const remove = createRoute({
  method: "delete",
  path: "/v1/tasks/{id}",
  summary: "Delete a task that no time entry uses",
  request: { params: taskId },
  responses: {
    204: { description: "The task was deleted" },
    ...notFound,
    409: { description: "A time entry uses the task; archive it instead", content: json(Problem) },
    ...forbidden,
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
    })
    .openapi(archive, async (c) => {
      return c.json(await archiveTask(database, c.get("actor"), c.req.valid("param").id), 200);
    })
    .openapi(unarchive, async (c) => {
      return c.json(await unarchiveTask(database, c.get("actor"), c.req.valid("param").id), 200);
    })
    .openapi(remove, async (c) => {
      await deleteTask(database, c.get("actor"), c.req.valid("param").id);
      return c.body(null, 204);
    });
}
