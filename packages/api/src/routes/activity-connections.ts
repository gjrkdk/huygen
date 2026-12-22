import { createRoute, z } from "@hono/zod-openapi";
import { activityProviders, connectionStatuses, type ActivityConnection, type Identity } from "@huygen/domain";
import { createRouter } from "../router";
import { json, Problem, unauthenticated } from "../schemas";
import { ProviderRedirect, sendTo } from "./sign-in-providers";

const provider = z.enum(activityProviders);

const status = z.enum(connectionStatuses).openapi({
  description:
    "not_connected before the user connects it; connected while Huygen has access; disconnected when its access can no longer be refreshed, so it needs connecting again",
});

const GitHubConnection = z
  .object({
    provider: z.literal("github"),
    status,
    installations: z
      .array(
        z.object({
          account: z.string().openapi({ description: "The GitHub account or organization", example: "acme" }),
          repositories: z.enum(["all", "selected"]).openapi({ description: "Whether the app may read all its repositories or only selected ones" }),
        }),
      )
      .nullable()
      .openapi({
        description:
          "Where the GitHub App of this server is installed and the user has access, without suspended installations; null when GitHub is not connected or could not be reached",
      }),
    installUrl: z.string().openapi({
      format: "uri",
      description: "Where to install the GitHub App on another account or organization; in an organization the user does not own, an owner has to install it",
    }),
  })
  .openapi("GitHubConnection");

const LinearConnection = z.object({ provider: z.literal("linear"), status }).openapi("LinearConnection");

const ActivityConnections = z
  .object({
    connections: z.array(z.discriminatedUnion("provider", [GitHubConnection, LinearConnection])).openapi({
      description:
        "What the user can connect on this server for activity suggestions: GitHub, only when its keys and GITHUB_APP_SLUG are set, and Linear, only when its keys are set",
    }),
  })
  .openapi("ActivityConnections");

const path = z.object({ provider });

const notSetUp = { 404: { description: "The connection is not set up on this server", content: json(Problem) } };

const list = createRoute({
  method: "get",
  path: "/v1/profile/activity-connections",
  summary: "List what the signed in user can connect for activity suggestions, and whether it is connected",
  description: "Asks GitHub now where its app is installed for the user, and refreshes the tokens of the connections when needed.",
  responses: { 200: { description: "The connections", content: json(ActivityConnections) }, ...unauthenticated },
});

const connect = createRoute({
  method: "post",
  path: "/v1/profile/activity-connections/{provider}",
  summary: "Start connecting GitHub or Linear for activity suggestions",
  description:
    "A link of its own, apart from signing in: it does not make GitHub or Linear a way to sign in, and signing in with GitHub does not connect it. Linear is asked for the scope read only. The account may have another email address than the user. It replaces an account of the same provider the user connected before. An account that is connected to another Huygen account comes back to /profile?provider=github-activity, or linear-activity, with the error account_already_linked_to_different_user.",
  request: { params: path },
  responses: {
    200: {
      description:
        "Where to send the user: the provider's own page to allow Huygen. The provider sends the user back to /api/auth/callback/github-activity or /api/auth/callback/linear-activity, which returns to /profile; the cookie that ties the answer to this request is set.",
      content: json(ProviderRedirect),
    },
    ...notSetUp,
    ...unauthenticated,
  },
});

const disconnect = createRoute({
  method: "delete",
  path: "/v1/profile/activity-connections/{provider}",
  summary: "Disconnect GitHub or Linear from activity suggestions",
  description:
    "Revokes the token of the connection at the provider and deletes the stored tokens; a revocation that fails does not stop it. Keeps which moments the user approved or ignored and where activity goes, and leaves signing in with GitHub as it is.",
  request: { params: path },
  responses: { 204: { description: "Disconnected" }, ...notSetUp, ...unauthenticated },
});

export function activityConnectionRoutes(identity: Identity, connectionsOf: (requestHeaders: Headers) => Promise<ActivityConnection[]>) {
  return createRouter()
    .openapi(list, async (c) => c.json({ connections: await connectionsOf(c.req.raw.headers) }, 200))
    .openapi(connect, (c) => sendTo(c, identity.startConnectingActivity(c.req.valid("param").provider, c.req.raw.headers)))
    .openapi(disconnect, async (c) => {
      await identity.disconnectActivity(c.req.valid("param").provider, c.req.raw.headers);
      return c.body(null, 204);
    });
}
