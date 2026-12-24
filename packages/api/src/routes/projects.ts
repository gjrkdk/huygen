import { createRoute, z } from "@hono/zod-openapi";
import {
  addProject,
  addProjectMemberRate,
  addProjectRate,
  addTaskRate,
  billingModes,
  changeProjectBillingMode,
  changeProjectTasks,
  deleteProject,
  listProjects,
  type Actor,
  type Database,
} from "@huygen/domain";
import { createRouter } from "../router";
import { Money, Problem, Task, forbidden, invalidInput, json, startsOn, startsTodayByDefault, unauthenticated } from "../schemas";

export const NewProject = z
  .object({
    clientId: z.string().openapi({ format: "uuid" }),
    name: z.string().openapi({ example: "Website" }),
    hourlyRate: Money,
    startsOn: startsTodayByDefault,
  })
  .openapi("NewProject", { description: "A new project; its hourlyRate becomes its first rate, starting on startsOn" });

const ProjectRate = z.object({ hourlyRate: Money, startsOn }).openapi("ProjectRate");

const TaskRate = z
  .object({
    task: z.object({ id: z.uuid(), name: z.string().openapi({ example: "Design" }) }),
    hourlyRate: Money,
    startsOn,
  })
  .openapi("TaskRate", {
    description: "A rate of one task on the project, valid from its start date until the next rate of that task",
  });

const MemberRate = z
  .object({
    person: z.object({ id: z.string(), name: z.string().openapi({ example: "Grace Hopper" }) }),
    hourlyRate: Money,
    startsOn,
  })
  .openapi("MemberRateOnProject", {
    description: "A rate of one person on the project, valid from its start date until the next rate of that person on the project",
  });

const BillingMode = z.enum(billingModes, { error: "Choose to bill at the project rate or by person." }).openapi("BillingMode", {
  description:
    "project: every entry gets the project rate. person: an entry gets its person's rate on the project valid on its date, else their default rate valid on its date, else the project rate. A task rate wins in both modes.",
});

export const Project = z
  .object({
    id: z.uuid(),
    name: z.string().openapi({ example: "Website" }),
    client: z.object({ id: z.uuid(), name: z.string().openapi({ example: "Acme" }) }),
    billingMode: BillingMode.optional().openapi({ description: "How the project bills; left out for a member" }),
    hourlyRate: Money.optional().openapi({ description: "The rate valid today; left out for a member, who sees no rates" }),
    rates: z
      .array(ProjectRate)
      .optional()
      .openapi({ description: "Every rate of the project, the latest start date first; left out for a member" }),
    taskRates: z.array(TaskRate).optional().openapi({
      description: "Every task rate on the project, the latest start date first, then by task name; left out for a member",
    }),
    memberRates: z.array(MemberRate).optional().openapi({
      description:
        "Every rate of a person on the project, the latest start date first, then by name; left out for a member. They apply while the project bills by person.",
    }),
    tasks: z.array(Task).openapi({ description: "The tasks available on the project, by name" }),
  })
  .openapi("Project", {
    description:
      "A project of a client. Its hourlyRate is the rate valid today. A member reads the project without its rates. The rate with the earliest start date also applies to every date before it. An entry on a task gets the task rate valid on its date if there is one; otherwise, on a project billing by person, the rate of its person on the project valid on that date if there is one, else the default rate of its person valid on that date if there is one; otherwise the project rate valid on that date.",
  });

const NewProjectRate = z
  .object({
    hourlyRate: Money,
    startsOn: startsTodayByDefault,
  })
  .openapi("NewProjectRate");

const NewTaskRate = z
  .object({
    hourlyRate: Money,
    startsOn: startsTodayByDefault,
  })
  .openapi("NewTaskRate");

const NewMemberRate = z
  .object({
    hourlyRate: Money,
    startsOn: startsTodayByDefault,
  })
  .openapi("NewMemberRateOnProject");

const ProjectBillingMode = z.object({ billingMode: BillingMode }).openapi("ProjectBillingMode");

const ProjectTasks = z
  .object({ taskIds: z.array(z.string().openapi({ format: "uuid" })) })
  .openapi("ProjectTasks");

const projectId = z.object({ id: z.string().openapi({ format: "uuid" }) });

const projectAndTaskId = projectId.extend({ taskId: z.string().openapi({ format: "uuid" }) });

const projectAndUserId = projectId.extend({ userId: z.string() });

const projectNotFound = {
  404: { description: "The workspace has no such project", content: json(Problem) },
} as const;

export const ProjectList = z.object({ projects: z.array(Project) });

export async function projectList(database: Database, actor: Actor) {
  return { projects: await listProjects(database, actor) };
}

const list = createRoute({
  method: "get",
  path: "/v1/projects",
  summary: "List the projects of the workspace, by name, each with its client",
  responses: {
    200: { description: "The projects", content: json(ProjectList) },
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
    ...forbidden,
  },
});

const addRate = createRoute({
  method: "post",
  path: "/v1/projects/{id}/rates",
  summary:
    "Give a project a new hourly rate from a start date on. Entries of the project from that date on that are not on an invoice and not covered by a later rate get the new rate. A rate with an earlier start date than every other rate also covers the entries before it. A rate with the same start date is replaced.",
  request: {
    params: projectId,
    body: { content: json(NewProjectRate), required: true },
  },
  responses: {
    201: { description: "The project with its new rate", content: json(Project) },
    ...projectNotFound,
    ...invalidInput,
    ...unauthenticated,
    ...forbidden,
  },
});

const addTaskRateRoute = createRoute({
  method: "post",
  path: "/v1/projects/{id}/tasks/{taskId}/rates",
  summary:
    "Give a task on a project its own hourly rate from a start date on; it wins over the project rate. Entries of the project on that task from that date on that are not on an invoice and not covered by a later rate of that task get the new rate. A task rate does not cover dates before its start date. A rate of the task with the same start date is replaced.",
  request: {
    params: projectAndTaskId,
    body: { content: json(NewTaskRate), required: true },
  },
  responses: {
    201: { description: "The project with its new task rate", content: json(Project) },
    404: { description: "The workspace has no such project, or the task is not available on it", content: json(Problem) },
    ...invalidInput,
    ...unauthenticated,
    ...forbidden,
  },
});

const addMemberRateRoute = createRoute({
  method: "post",
  path: "/v1/projects/{id}/members/{userId}/rates",
  summary:
    "Give a member their own hourly rate on a project billing by person, from a start date on, in the client's currency; it wins over their default rate, and a task rate wins over it. Entries of that member on the project from that date on that are not on an invoice, not on a task with a rate and not covered by a later rate of theirs on the project get the new rate. It does not cover dates before its start date. A rate of the member on the project with the same start date is replaced.",
  request: {
    params: projectAndUserId,
    body: { content: json(NewMemberRate), required: true },
  },
  responses: {
    201: { description: "The project with the member's new rate", content: json(Project) },
    404: { description: "The workspace has no such project or member", content: json(Problem) },
    ...invalidInput,
    ...unauthenticated,
    ...forbidden,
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
    ...forbidden,
  },
});

const changeBillingMode = createRoute({
  method: "put",
  path: "/v1/projects/{id}/billing-mode",
  summary:
    "Bill a project at the project rate or by person. Entries of the project that are not on an invoice and whose rate comes from the project rate, a person's rate on the project or a person's default rate get the rate of the new mode.",
  request: { params: projectId, body: { content: json(ProjectBillingMode), required: true } },
  responses: {
    200: { description: "The project with its billing mode", content: json(Project) },
    ...projectNotFound,
    ...invalidInput,
    ...unauthenticated,
    ...forbidden,
  },
});

const remove = createRoute({
  method: "delete",
  path: "/v1/projects/{id}",
  summary: "Delete a project without time entries and invoice lines",
  description:
    "A running timer counts as a time entry and a line of a draft as an invoice line. Its rates, task rates, member rates, choice of tasks and remembered choices for suggestions go with it; the tasks stay. A later import treats the project as one it has not seen. Keeps working while the workspace is read only.",
  request: { params: projectId },
  responses: {
    204: { description: "The project was deleted" },
    ...projectNotFound,
    409: { description: "A time entry, a running timer or an invoice line uses the project; the error says which", content: json(Problem) },
    ...unauthenticated,
    ...forbidden,
  },
});

export function projectRoutes(database: Database) {
  return createRouter()
    .openapi(list, async (c) => {
      return c.json(await projectList(database, c.get("actor")), 200);
    })
    .openapi(add, async (c) => {
      return c.json(await addProject(database, c.get("actor"), c.req.valid("json")), 201);
    })
    .openapi(addRate, async (c) => {
      return c.json(await addProjectRate(database, c.get("actor"), c.req.valid("param").id, c.req.valid("json")), 201);
    })
    .openapi(addTaskRateRoute, async (c) => {
      const { id, taskId } = c.req.valid("param");
      return c.json(await addTaskRate(database, c.get("actor"), id, taskId, c.req.valid("json")), 201);
    })
    .openapi(addMemberRateRoute, async (c) => {
      const { id, userId } = c.req.valid("param");
      return c.json(await addProjectMemberRate(database, c.get("actor"), id, userId, c.req.valid("json")), 201);
    })
    .openapi(changeBillingMode, async (c) => {
      return c.json(await changeProjectBillingMode(database, c.get("actor"), c.req.valid("param").id, c.req.valid("json")), 200);
    })
    .openapi(changeTasks, async (c) => {
      const { taskIds } = c.req.valid("json");
      return c.json(await changeProjectTasks(database, c.get("actor"), c.req.valid("param").id, taskIds), 200);
    })
    .openapi(remove, async (c) => {
      await deleteProject(database, c.get("actor"), c.req.valid("param").id);
      return c.body(null, 204);
    });
}
