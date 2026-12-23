import { createRoute, z } from "@hono/zod-openapi";
import type { Identity } from "@huygen/domain";
import { createRouter } from "../router";
import { channelOf } from "../session-guard";
import { invalidInput, json, Problem, signInRequired } from "../schemas";
import { setCookies } from "./identity";

const WorkspaceOfAccount = z
  .object({
    id: z.uuid(),
    name: z.string().openapi({ description: "The workspace's company name, or Unnamed workspace for a workspace without one", example: "Acme Consulting B.V." }),
  })
  .openapi("WorkspaceOfAccount");

const AccountDeletion = z
  .object({
    email: z.email().openapi({ description: "The address to type to delete the account", example: "ada@example.com" }),
    deletedWorkspaces: z
      .array(WorkspaceOfAccount)
      .openapi({ description: "The workspaces the user owns alone: they are deleted with the account, with all their data" }),
    blockingWorkspaces: z.array(WorkspaceOfAccount).openapi({
      description: "The workspaces the user owns that have other members: while there is one, the account cannot be deleted",
    }),
  })
  .openapi("AccountDeletion");

const AccountDeletionRequest = z
  .object({
    email: z.string({ error: "Type your email address to delete your account." }).openapi({ example: "ada@example.com" }),
  })
  .openapi("AccountDeletionRequest");

const showDeletion = createRoute({
  method: "get",
  path: "/v1/account/deletion",
  summary: "Show what deleting the account of the signed in user deletes",
  description: "Answers a user who is no longer in any workspace too.",
  responses: { 200: { description: "What goes with the account", content: json(AccountDeletion) }, ...signInRequired },
});

const removeAccount = createRoute({
  method: "delete",
  path: "/v1/account",
  summary: "Delete the account of the signed in user and sign out",
  description:
    "The user types their email address to confirm. Refused while the user owns a workspace that has other members: hand the ownership to an admin or delete that workspace first. Otherwise the workspaces the user owns alone are deleted with all their data and their subscriptions to the paid plan are cancelled, as deleting a workspace does, and this cannot be undone. Invoices may have to be kept for years by law: download them first. The user leaves every other workspace, whose time stays under Deleted user; the name, email address, password, sessions and connected apps of the account are deleted, and so are its approved and ignored calendar events, its calendar links and its machines with their tokens and agent events; Huygen revokes its access at Google for signing in and for the calendar, revokes its tokens at GitHub for signing in and for suggestions, and deletes its Microsoft tokens; and the session cookie is cleared. Works for a user who is no longer in any workspace too.",
  request: { body: { content: json(AccountDeletionRequest), required: true } },
  responses: {
    204: { description: "The account was deleted and signed out; the session cookie is cleared" },
    ...invalidInput,
    ...signInRequired,
    403: { description: "The user owns a workspace that has other members", content: json(Problem) },
  },
});

export function accountRoutes(identity: Identity) {
  return createRouter()
    .openapi(showDeletion, async (c) => c.json(await identity.accountDeletion(c.req.raw.headers), 200))
    .openapi(removeAccount, async (c) => {
      const { sessionCookies } = await identity.deleteAccount(c.req.raw.headers, c.req.valid("json"), channelOf(c));
      setCookies(c, sessionCookies);
      return c.body(null, 204);
    });
}
