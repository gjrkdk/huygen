import { createRoute, z } from "@hono/zod-openapi";
import { listWorkspaces, roles, type Database, type Identity } from "@huygen/domain";
import { createRouter } from "../router";
import { invalidInput, json, Problem, signInRequired, unauthenticated } from "../schemas";
import { Session, session } from "./identity";

const WorkspaceOfUser = z
  .object({
    id: z.uuid(),
    name: z.string().nullable().openapi({ description: "The workspace's company name; null when it has none yet", example: "Gent Studio BV" }),
    role: z.enum(roles).openapi({ description: "The signed in user's role in this workspace" }),
    current: z.boolean().openapi({ description: "true for the workspace the session is in" }),
  })
  .openapi("WorkspaceOfUser");

const NewWorkspace = z.object({ name: z.string().openapi({ example: "Side Project" }) }).openapi("NewWorkspace");

const WorkspaceChoice = z.object({ workspaceId: z.string().openapi({ format: "uuid" }) }).openapi("WorkspaceChoice");

const list = createRoute({
  method: "get",
  path: "/v1/workspaces",
  summary: "List the workspaces the signed in user belongs to",
  responses: {
    200: {
      description: "The workspaces, by name",
      content: json(z.object({ workspaces: z.array(WorkspaceOfUser) })),
    },
    ...unauthenticated,
  },
});

const create = createRoute({
  method: "post",
  path: "/v1/workspaces",
  summary: "Create a workspace with the signed in user as its owner",
  description: "The new workspace becomes the current one of the session.",
  request: { body: { content: json(NewWorkspace), required: true } },
  responses: {
    201: { description: "The session, now in the new workspace", content: json(Session) },
    ...invalidInput,
    ...signInRequired,
  },
});

const choose = createRoute({
  method: "put",
  path: "/v1/session/workspace",
  summary: "Switch the session to another workspace of the signed in user",
  description: "The next sign in starts in the workspace used last.",
  request: { body: { content: json(WorkspaceChoice), required: true } },
  responses: {
    200: { description: "The session, now in the chosen workspace", content: json(Session) },
    ...invalidInput,
    404: { description: "The user is not a member of that workspace", content: json(Problem) },
    ...unauthenticated,
  },
});

export function workspacesRoutes(database: Database, identity: Identity) {
  return createRouter()
    .openapi(list, async (c) => c.json({ workspaces: await listWorkspaces(database, c.get("actor")) }, 200))
    .openapi(create, async (c) => c.json(session(await identity.createWorkspace(c.req.raw.headers, c.req.valid("json"))), 201))
    .openapi(choose, async (c) =>
      c.json(session(await identity.switchWorkspace(c.req.raw.headers, c.req.valid("json").workspaceId)), 200),
    );
}
