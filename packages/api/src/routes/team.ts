import { createRoute, z } from "@hono/zod-openapi";
import {
  addMemberRate,
  changeRole,
  getInvitation,
  invitableRoles,
  inviteColleague,
  leaveWorkspace,
  listTeam,
  removeMember,
  revokeInvitation,
  roles,
  transferOwnership,
  type BillingPort,
  type Database,
  type EmailTransport,
  type Identity,
  type Invitation as StoredInvitation,
} from "@huygen/domain";
import { createRouter } from "../router";
import { forbidden, freePlanLimit, invalidInput, json, Money, Problem, startsOn, startsTodayByDefault, signInRequired, signUpLimited, unauthenticated } from "../schemas";
import { AgreedToTerms, Session, session, setCookies } from "./identity";

const InvitableRole = z
  .enum(invitableRoles, { error: "Choose admin or member." })
  .openapi("InvitableRole", { description: "admin: runs the workspace; member: logs their own time. Only the owner invites admins." });

const Invitation = z
  .object({
    id: z.uuid(),
    email: z.email().openapi({ example: "grace@example.com" }),
    role: InvitableRole,
    expiresAt: z.iso.datetime().openapi({ description: "When the link stops working: 7 days after it was sent" }),
  })
  .openapi("Invitation");

const DefaultRate = z
  .object({ hourlyRate: Money, startsOn })
  .openapi("DefaultRate");

export const TeamMember = z
  .object({
    id: z.uuid().openapi({
      description: "The membership; the audit log records its removal, leaving and role changes under this id, and a transfer of the ownership under the workspace id",
    }),
    userId: z.string(),
    name: z.string().openapi({ description: "Empty until the person gives a name", example: "Grace Hopper" }),
    displayName: z.string().openapi({ description: "How Huygen shows the person: their name, or their email address while they have none", example: "Grace Hopper" }),
    email: z.email(),
    role: z.enum(roles),
    hourlyRate: Money.nullable().openapi({ description: "The default rate valid today; null when none is" }),
    rates: z.array(DefaultRate).openapi({ description: "Every default rate of the member, the latest start date first" }),
  })
  .openapi("TeamMember", {
    description:
      "A member of the workspace. A default rate is in the workspace's default currency and applies to the member's time on projects billing by person, as the same number in the client's currency, from its start date until the next one.",
  });

const NewDefaultRate = z
  .object({
    hourlyRate: Money,
    startsOn: startsTodayByDefault,
  })
  .openapi("NewDefaultRate");

const Team = z.object({ members: z.array(TeamMember), invitations: z.array(Invitation) }).openapi("Team");

const NewInvitation = z
  .object({
    email: z.string().openapi({ example: "grace@example.com" }),
    role: InvitableRole.openapi({ example: "member" }),
  })
  .openapi("NewInvitation");

const InvitationDetails = z
  .object({
    email: z.email().openapi({ description: "The address the invitation was sent to; signing up needs this address" }),
    role: InvitableRole,
    workspaceName: z.string().nullable().openapi({ description: "The workspace's company name; null when it has none yet" }),
  })
  .openapi("InvitationDetails");

const InvitedSignUp = z
  .object({
    name: z.string().openapi({ example: "Grace Hopper" }),
    email: z.email().openapi({ example: "grace@example.com" }),
    password: z.string().min(8).max(128).openapi({ example: "correct horse battery" }),
    agreedToTerms: AgreedToTerms,
  })
  .openapi("InvitedSignUp");

const RoleChange = z.object({ role: InvitableRole.openapi({ example: "admin" }) }).openapi("RoleChange");

const OwnershipTransfer = z
  .object({ userId: z.string().openapi({ description: "The admin who becomes the owner" }) })
  .openapi("OwnershipTransfer");

const memberParam = z.object({ userId: z.string().openapi({ description: "The user id of the member" }) });

const memberNotFound = {
  404: { description: "The person is not a member of the workspace", content: json(Problem) },
} as const;

const InvitedSignIn = z
  .object({
    email: z.email().openapi({ example: "grace@example.com" }),
    password: z.string().min(8).max(128).openapi({ example: "correct horse battery" }),
  })
  .openapi("InvitedSignIn");

const tokenParam = z.object({ token: z.string().openapi({ description: "The token from the link in the invitation email" }) });

const invitationNotOpen = {
  404: { description: "The link is not valid", content: json(Problem) },
  410: { description: "The invitation has expired, was used or was revoked", content: json(Problem) },
} as const;

const team = createRoute({
  method: "get",
  path: "/v1/team",
  summary: "List the members of the workspace and its open invitations",
  responses: { 200: { description: "The members, oldest first, and the open invitations", content: json(Team) }, ...unauthenticated, ...forbidden },
});

const invite = createRoute({
  method: "post",
  path: "/v1/team/invitations",
  summary: "Invite a colleague by email",
  description:
    "Emails a link to join the workspace, with the workspace's invoice email address as reply-to. The link works once, for 7 days. Admins invite members; only the owner invites admins.",
  request: { body: { content: json(NewInvitation), required: true } },
  responses: {
    201: { description: "The invitation was sent", content: json(Invitation) },
    ...invalidInput,
    ...freePlanLimit,
    404: { description: "Email is not set up on this server", content: json(Problem) },
    502: { description: "The email could not be sent; nothing was kept", content: json(Problem) },
    ...unauthenticated,
    ...forbidden,
  },
});

const addDefaultRate = createRoute({
  method: "post",
  path: "/v1/team/members/{userId}/rates",
  summary:
    "Give a member a default hourly rate from a start date on. Their entries from that date on, on projects billing by person, that are not on an invoice, have no task rate and are not covered by a later default rate get the new rate. A default rate with the same start date is replaced.",
  request: { params: z.object({ userId: z.string() }), body: { content: json(NewDefaultRate), required: true } },
  responses: {
    201: {
      description: "The member's default rates",
      content: json(TeamMember.pick({ userId: true, hourlyRate: true, rates: true }).openapi("MemberRates")),
    },
    ...invalidInput,
    404: { description: "The person is not a member of the workspace", content: json(Problem) },
    ...unauthenticated,
    ...forbidden,
  },
});

const revoke = createRoute({
  method: "delete",
  path: "/v1/team/invitations/{id}",
  summary: "Revoke an open invitation",
  description: "The link stops working at once.",
  request: { params: z.object({ id: z.string().openapi({ format: "uuid" }) }) },
  responses: {
    204: { description: "The invitation was revoked" },
    404: { description: "There is no such open invitation in the workspace", content: json(Problem) },
    ...unauthenticated,
    ...forbidden,
  },
});

const remove = createRoute({
  method: "delete",
  path: "/v1/team/members/{userId}",
  summary: "Remove a member from the workspace",
  description:
    "Their time stays, on invoices and in unbilled time, shown with their name and (removed). They lose access at once, their connected apps for the workspace are revoked and a running timer of theirs is stopped. Admins remove members; only the owner removes admins; the owner cannot be removed. On a workspace that pays for the paid plan, the subscription then counts the members who stay, and the unused time is credited on the next invoice.",
  request: { params: memberParam },
  responses: { 204: { description: "The member was removed" }, ...memberNotFound, ...unauthenticated, ...forbidden },
});

const leave = createRoute({
  method: "post",
  path: "/v1/team/leave",
  summary: "Leave the workspace",
  description:
    "Ends your own membership, like removing: your time stays, your connected apps for the workspace are revoked and a running timer is stopped. The owner hands the ownership to an admin before leaving. On a workspace that pays for the paid plan, the subscription then counts the members who stay.",
  responses: { 204: { description: "You left the workspace" }, ...unauthenticated, ...forbidden },
});

const changeMemberRole = createRoute({
  method: "put",
  path: "/v1/team/members/{userId}/role",
  summary: "Make a member an admin or an admin a member",
  description: "Only the owner changes roles. The owner's own role changes only by handing the ownership to an admin.",
  request: { params: memberParam, body: { content: json(RoleChange), required: true } },
  responses: { 204: { description: "The role was changed" }, ...invalidInput, ...memberNotFound, ...unauthenticated, ...forbidden },
});

const handOverOwnership = createRoute({
  method: "post",
  path: "/v1/team/ownership",
  summary: "Hand the ownership to an admin",
  description: "The admin becomes the owner and the owner becomes an admin. A workspace always has exactly one owner.",
  request: { body: { content: json(OwnershipTransfer), required: true } },
  responses: { 204: { description: "The ownership was handed over" }, ...invalidInput, ...memberNotFound, ...unauthenticated, ...forbidden },
});

const showInvitation = createRoute({
  method: "get",
  path: "/v1/invitations/{token}",
  summary: "Show an invitation to the person who has its link",
  description: "Needs no session.",
  request: { params: tokenParam },
  responses: { 200: { description: "The open invitation", content: json(InvitationDetails) }, ...invitationNotOpen },
});

const signUpThroughInvitation = createRoute({
  method: "post",
  path: "/v1/invitations/{token}/sign-up",
  summary: "Create an account through an invitation, join its workspace and sign in",
  description: "Needs no session. The account joins the inviting workspace only and gets no workspace of its own.",
  request: { params: tokenParam, body: { content: json(InvitedSignUp), required: true } },
  responses: {
    201: { description: "Signed up and signed in; the session cookie is set", content: json(Session) },
    ...invalidInput,
    ...invitationNotOpen,
    ...signUpLimited,
  },
});

const signInThroughInvitation = createRoute({
  method: "post",
  path: "/v1/invitations/{token}/sign-in",
  summary: "Sign in with an existing account through an invitation, and join its workspace",
  description: "Needs no session. The account must have the invited email address; the joined workspace becomes the current one.",
  request: { params: tokenParam, body: { content: json(InvitedSignIn), required: true } },
  responses: {
    200: { description: "Signed in and joined; the session cookie is set", content: json(Session) },
    ...invalidInput,
    401: { description: "The email address or password is wrong", content: json(Problem) },
    ...invitationNotOpen,
  },
});

const acceptInvitation = createRoute({
  method: "post",
  path: "/v1/invitations/{token}/accept",
  summary: "Join the invitation's workspace with the signed in account",
  description:
    "The account must have the invited email address. The joined workspace becomes the current one of the session. On a workspace that pays for the paid plan, the subscription then counts the new member, with the prorated amount on the next invoice.",
  request: { params: tokenParam },
  responses: {
    200: { description: "Joined; the session is now in the joined workspace", content: json(Session) },
    ...invalidInput,
    ...invitationNotOpen,
    ...signInRequired,
  },
});

function representation(invitation: StoredInvitation) {
  return { ...invitation, expiresAt: invitation.expiresAt.toISOString() };
}

export function teamRoutes(database: Database, identity: Identity, transport: EmailTransport | null, billing: BillingPort | null) {
  return createRouter()
    .openapi(team, async (c) => {
      const { members, invitations } = await listTeam(database, c.get("actor"));
      return c.json({ members, invitations: invitations.map(representation) }, 200);
    })
    .openapi(invite, async (c) => {
      const sending = { transport, appUrl: identity.appUrlOf(c.req.raw), billing: billing !== null };
      const invitation = await inviteColleague(database, c.get("actor"), c.req.valid("json"), sending);
      return c.json(representation(invitation), 201);
    })
    .openapi(addDefaultRate, async (c) => {
      return c.json(await addMemberRate(database, c.get("actor"), c.req.valid("param").userId, c.req.valid("json")), 201);
    })
    .openapi(revoke, async (c) => {
      await revokeInvitation(database, c.get("actor"), c.req.valid("param").id);
      return c.body(null, 204);
    })
    .openapi(remove, async (c) => {
      await removeMember(database, c.get("actor"), c.req.valid("param").userId, { billing });
      return c.body(null, 204);
    })
    .openapi(leave, async (c) => {
      await leaveWorkspace(database, c.get("actor"), { billing });
      return c.body(null, 204);
    })
    .openapi(changeMemberRole, async (c) => {
      await changeRole(database, c.get("actor"), c.req.valid("param").userId, c.req.valid("json").role);
      return c.body(null, 204);
    })
    .openapi(handOverOwnership, async (c) => {
      await transferOwnership(database, c.get("actor"), c.req.valid("json").userId);
      return c.body(null, 204);
    })
    .openapi(showInvitation, async (c) => c.json(await getInvitation(database, c.req.valid("param").token), 200))
    .openapi(signUpThroughInvitation, async (c) => {
      const { actor, sessionCookies } = await identity.signUpThroughInvitation({ token: c.req.valid("param").token, ...c.req.valid("json") });
      setCookies(c, sessionCookies);
      return c.json(session(actor), 201);
    })
    .openapi(signInThroughInvitation, async (c) => {
      const { actor, sessionCookies } = await identity.signInThroughInvitation({ token: c.req.valid("param").token, ...c.req.valid("json") });
      setCookies(c, sessionCookies);
      return c.json(session(actor), 200);
    })
    .openapi(acceptInvitation, async (c) =>
      c.json(session(await identity.acceptInvitation(c.req.raw.headers, c.req.valid("param").token)), 200),
    );
}
