import { requireMcpAuth } from "@better-auth/mcp";
import { and, asMemberUser, eq, isNull, members, sql, users, type Database, type Role, type Transaction } from "@huygen/db";
import { createBetterAuth, createConnectableAuth, isBetterAuthError, mcpResource, type IdentityOptions } from "./better-auth";
import { InvalidInput, rejectInvalid } from "../invalid-input";
import {
  passwordResetMessage,
  passwordResetRequested,
  PasswordResetLinkInvalid,
  PasswordResetNotSetUp,
  type NewPassword,
  type PasswordResetRequest,
  type PasswordResetSending,
} from "./password-reset";
import { systemEmail } from "./system-email";
import type { Email, EmailTransport } from "../billing/email-transport";
import { acceptInvitation, openInvitation, refuseAnotherAddress } from "./invitations";
import { roleAllows } from "./roles";
import { defaultSignUpPolicy } from "./sign-up-policy";
import { accessLevelMissing, accessOfAppToken, connectApp, type AccessLevel } from "./connected-apps";
import {
  currentWorkspace,
  createOwnedWorkspace,
  holdWorkspaceInSession,
  isInAnyWorkspace,
  lastUsedWorkspace,
  switchToWorkspace,
  validatedWorkspaceName,
  type NewWorkspace,
} from "./workspaces";

export type Channel = { source: "web" } | { source: "api" } | { source: "mcp"; app: string };

export interface Actor {
  userId: string;
  email: string;
  workspaceId: string;
  role: Role;
  channel?: Channel | undefined;
}

export type WorkspaceMember = Pick<Actor, "workspaceId" | "userId">;

export interface Credentials {
  email: string;
  password: string;
}

export interface NewAccount extends Credentials {
  name: string;
}

export interface InvitedSignUp extends NewAccount {
  token: string;
}

export interface InvitedSignIn extends Credentials {
  token: string;
}

const noWorkspace = { workspaceId: null, role: null } as const;

const maxNameLength = 100;

export function validatedName(name: string) {
  const trimmed = name.trim();
  rejectInvalid<"name">({
    name: trimmed === "" ? "Enter your name." : trimmed.length > maxNameLength ? `Keep your name to ${maxNameLength} characters.` : undefined,
  });
  return trimmed;
}

export interface SignedIn {
  actor: Actor;
  sessionCookies: string[];
}

export type Session = Actor | (Pick<Actor, "userId" | "email"> & { workspaceId: null; role: null });

export interface SignedInSession {
  session: Session;
  sessionCookies: string[];
}

export class Unauthenticated extends Error {
  constructor() {
    super("Sign in to continue.");
  }
}

const noWorkspaceLeft = "You are no longer in a workspace. Create a workspace of your own, or open an invitation link to join one.";

export class NoWorkspace extends Error {
  constructor() {
    super(noWorkspaceLeft);
  }
}

export class Forbidden extends Error {
  constructor(message = "Your role does not allow this.") {
    super(message);
  }
}

export class SignUpClosed extends Error {
  constructor() {
    super("Sign up is closed on this server. Ask someone in a workspace to invite you.");
  }
}

export class InvalidCredentials extends Error {
  constructor() {
    super("The email address or password is wrong.");
  }
}

function emailTaken() {
  return new InvalidInput<keyof Credentials>({ email: "An account with this email address already exists." });
}

export interface ConnectingApp {
  name: string;
  uri: string | null;
}

export class UnknownApp extends Error {
  constructor() {
    super("This app is not known to Huygen. Start connecting it again from the app.");
  }
}

function connectionRequestInvalid() {
  return new InvalidInput<"query">({
    query: "This request to connect an app has expired or is not valid. Start connecting it again from the app.",
  });
}

export type Identity = ReturnType<typeof createIdentity>;

export type ConnectionDecision = { allow: false } | { allow: true; access?: AccessLevel | undefined };

export interface McpCaller {
  actor: Actor;
  access: AccessLevel;
}

const noLongerAMember = "The user who allowed this app is no longer a member of its workspace.";

const revoked = "This app is no longer connected to the workspace. Connect it again to continue.";

function invalidToken(appUrl: string, reason: string, message = "Sign in again to continue.") {
  const challenge = [
    'Bearer error="invalid_token"',
    `error_description="${reason}"`,
    `resource_metadata="${appUrl}/.well-known/oauth-protected-resource/mcp"`,
  ].join(", ");
  return Response.json(
    { jsonrpc: "2.0", error: { code: -32000, message }, id: null },
    { status: 401, headers: { "www-authenticate": challenge } },
  );
}

const rememberedOrigins = 8;

function originOf(request: Request) {
  const url = new URL(request.url);
  const host = request.headers.get("x-forwarded-host")?.split(",")[0]?.trim() || url.host;
  const protocol = request.headers.get("x-forwarded-proto")?.split(",")[0]?.trim() || url.protocol.replace(/:$/, "");
  return `${protocol}://${host}`;
}

function sendWithoutRevealingTheAccount(transport: EmailTransport, email: Email) {
  void transport.send(email).catch((error: unknown) => {
    console.error("A password reset email could not be sent:", error);
  });
}

async function anAccountExists(executor: Database | Transaction) {
  const [account] = await executor.select({ id: users.id }).from(users).limit(1);
  return account !== undefined;
}

async function oneFirstSignUpAtATime(transaction: Transaction) {
  await transaction.execute(sql`select pg_advisory_xact_lock(hashtext('first sign up'))`);
}

export function createIdentity(database: Database, options: IdentityOptions) {
  const signUpPolicy = options.signUp ?? defaultSignUpPolicy;
  const auth = createBetterAuth(database, options);
  const binding = {
    async workspaceOf(userId: string, sessionToken: string) {
      const membership = await currentWorkspace(database, userId, sessionToken);
      if (!membership) throw new NoWorkspace();
      return membership.workspaceId;
    },
  };
  const connectableAuths = new Map<string, ReturnType<typeof createConnectableAuth>>();

  function appUrlOf(request: Request) {
    return options.baseUrl ?? originOf(request);
  }

  function connectableAuthAt(appUrl: string) {
    const known = connectableAuths.get(appUrl);
    if (known) return known;
    if (connectableAuths.size >= rememberedOrigins) connectableAuths.delete(connectableAuths.keys().next().value!);
    const created = createConnectableAuth(database, options.secret, appUrl, binding);
    connectableAuths.set(appUrl, created);
    return created;
  }

  function connectableAuthFor(request: Request) {
    return connectableAuthAt(appUrlOf(request));
  }

  async function sessionOf(requestHeaders: Headers) {
    const session = await auth.api.getSession({ headers: requestHeaders });
    if (!session) throw new Unauthenticated();
    return { user: session.user, token: session.session.token };
  }

  async function currentSession(requestHeaders: Headers): Promise<Session> {
    const { user, token } = await sessionOf(requestHeaders);
    const membership = await currentWorkspace(database, user.id, token);
    return { userId: user.id, email: user.email, ...(membership ?? noWorkspace) };
  }

  async function connectedActor(userId: string, workspaceId: string): Promise<Actor | undefined> {
    const [member] = await asMemberUser(database, userId, (transaction) =>
      transaction
        .select({ role: members.role, email: users.email })
        .from(members)
        .innerJoin(users, eq(users.id, members.userId))
        .where(and(eq(members.userId, userId), eq(members.workspaceId, workspaceId), isNull(members.endedAt))),
    );
    return member && { userId, email: member.email, workspaceId, role: member.role };
  }

  function passwordResetSetUp() {
    const { emailTransport, baseUrl } = options;
    return emailTransport && baseUrl ? { transport: emailTransport, appUrl: baseUrl } : null;
  }

  function refuseUnlessPasswordResetIsSetUp() {
    const setUp = passwordResetSetUp();
    if (!setUp) throw new PasswordResetNotSetUp();
    return setUp;
  }

  async function refuseClosedSignUp(transaction: Transaction) {
    if (signUpPolicy === "open") return;
    await oneFirstSignUpAtATime(transaction);
    if (await anAccountExists(transaction)) throw new SignUpClosed();
  }

  return {
    async signUpIsOpen() {
      return signUpPolicy === "open" || !(await anAccountExists(database));
    },

    async signUp({ name, email, password }: NewAccount): Promise<SignedIn> {
      const validName = validatedName(name);
      return database.transaction(async (transaction) => {
        await refuseClosedSignUp(transaction);
        const { headers, response } = await createBetterAuth(transaction, options)
          .api.signUpEmail({ body: { email, password, name: validName }, returnHeaders: true })
          .catch((error: unknown) => {
            throw isBetterAuthError(error, "UNPROCESSABLE_ENTITY") ? emailTaken() : error;
          });
        const actor = await createOwnedWorkspace(transaction, response.user, response.token!, null);
        return { actor, sessionCookies: headers.getSetCookie() };
      });
    },

    async signUpThroughInvitation({ token, name, email, password }: InvitedSignUp, now = new Date()): Promise<SignedIn> {
      const validName = validatedName(name);
      return database.transaction(async (transaction) => {
        const invitation = await openInvitation(transaction, token, now);
        refuseAnotherAddress(invitation, email, "Sign up");
        const { headers, response } = await createBetterAuth(transaction, options)
          .api.signUpEmail({ body: { email, password, name: validName }, returnHeaders: true })
          .catch((error: unknown) => {
            throw isBetterAuthError(error, "UNPROCESSABLE_ENTITY") ? emailTaken() : error;
          });
        const actor = await acceptInvitation(transaction, invitation, response.user, now);
        await holdWorkspaceInSession(transaction, actor.userId, response.token!, actor.workspaceId);
        return { actor, sessionCookies: headers.getSetCookie() };
      });
    },

    async signInThroughInvitation({ token, email, password }: InvitedSignIn, now = new Date()): Promise<SignedIn> {
      return database.transaction(async (transaction) => {
        const invitation = await openInvitation(transaction, token, now);
        refuseAnotherAddress(invitation, email, "Sign in");
        const { headers, response } = await createBetterAuth(transaction, options)
          .api.signInEmail({ body: { email, password }, returnHeaders: true })
          .catch((error: unknown) => {
            throw isBetterAuthError(error, "UNAUTHORIZED") ? new InvalidCredentials() : error;
          });
        const actor = await acceptInvitation(transaction, invitation, response.user, now);
        await holdWorkspaceInSession(transaction, actor.userId, response.token, actor.workspaceId);
        return { actor, sessionCookies: headers.getSetCookie() };
      });
    },

    async acceptInvitation(requestHeaders: Headers, token: string, now = new Date()): Promise<Actor> {
      const session = await sessionOf(requestHeaders);
      return database.transaction(async (transaction) => {
        const invitation = await openInvitation(transaction, token, now);
        refuseAnotherAddress(invitation, session.user.email, "Sign in");
        const actor = await acceptInvitation(transaction, invitation, session.user, now);
        await holdWorkspaceInSession(transaction, actor.userId, session.token, actor.workspaceId);
        return actor;
      });
    },

    async switchWorkspace(requestHeaders: Headers, workspaceId: string): Promise<Actor> {
      const { user, token } = await sessionOf(requestHeaders);
      const membership = await asMemberUser(database, user.id, (transaction) => switchToWorkspace(transaction, user.id, token, workspaceId));
      return { userId: user.id, email: user.email, ...membership };
    },

    async createWorkspace(requestHeaders: Headers, workspace: NewWorkspace): Promise<Actor> {
      const { user, token } = await sessionOf(requestHeaders);
      const name = validatedWorkspaceName(workspace);
      return database.transaction((transaction) => createOwnedWorkspace(transaction, user, token, name));
    },

    async signIn({ email, password }: Credentials): Promise<SignedInSession> {
      const { headers, response } = await auth.api
        .signInEmail({ body: { email, password }, returnHeaders: true })
        .catch((error: unknown) => {
          throw isBetterAuthError(error, "UNAUTHORIZED") ? new InvalidCredentials() : error;
        });
      const membership = await lastUsedWorkspace(database, response.user.id, response.token);
      return {
        session: { userId: response.user.id, email: response.user.email, ...(membership ?? noWorkspace) },
        sessionCookies: headers.getSetCookie(),
      };
    },

    session: currentSession,

    passwordResetIsAvailable() {
      return passwordResetSetUp() !== null;
    },

    async requestPasswordReset({ email }: PasswordResetRequest, { language }: PasswordResetSending) {
      const { transport, appUrl } = refuseUnlessPasswordResetIsSetUp();
      await createBetterAuth(database, options, async ({ user, token }) => {
        sendWithoutRevealingTheAccount(transport, systemEmail(transport, user.email, passwordResetMessage(language, appUrl, token)));
      }).api.requestPasswordReset({ body: { email } });
      return passwordResetRequested;
    },

    async resetPassword({ token, password }: NewPassword) {
      refuseUnlessPasswordResetIsSetUp();
      await auth.api.resetPassword({ body: { token, newPassword: password } }).catch((error: unknown) => {
        const invalidLink = ["INVALID_TOKEN", "USER_NOT_FOUND"].some((code) => isBetterAuthError(error, "BAD_REQUEST", code));
        throw invalidLink ? new PasswordResetLinkInvalid() : error;
      });
    },

    async signOut(requestHeaders: Headers) {
      await sessionOf(requestHeaders);
      const { headers } = await auth.api.signOut({ headers: requestHeaders, returnHeaders: true });
      return { sessionCookies: headers.getSetCookie() };
    },

    appUrlOf,

    handleOAuth(request: Request) {
      return connectableAuthFor(request).handler(request);
    },

    protectMcp(handler: (request: Request, caller: McpCaller) => Promise<Response>) {
      return (request: Request) => {
        const appUrl = appUrlOf(request);
        return requireMcpAuth(
          connectableAuthAt(appUrl),
          async (verified, claims) => {
            const actor = await connectedActor(String(claims.sub), String(claims.workspace_id));
            if (!actor) {
              if (await isInAnyWorkspace(database, String(claims.sub))) return invalidToken(appUrl, noLongerAMember);
              return invalidToken(appUrl, noWorkspaceLeft, noWorkspaceLeft);
            }
            const connection = await accessOfAppToken(database, { ...actor, clientId: String(claims.azp), issuedAt: Number(claims.iat) });
            if (!connection) return invalidToken(appUrl, revoked);
            return handler(verified, { actor: { ...actor, channel: { source: "mcp", app: connection.app } }, access: connection.access });
          },
          { resource: mcpResource(appUrl) },
        )(request);
      };
    },

    async connectingApp(request: Request, clientId: string): Promise<ConnectingApp> {
      const client = await connectableAuthFor(request)
        .api.getOAuthClientPublic({ headers: request.headers, query: { client_id: clientId } })
        .catch((error: unknown) => {
        throw isBetterAuthError(error, "NOT_FOUND") ? new UnknownApp() : error;
      });
      return { name: client.client_name ?? clientId, uri: client.client_uri ?? null };
    },

    async decideConnection(request: Request, actor: Actor, oauthQuery: string, decision: ConnectionDecision) {
      if (decision.allow && !decision.access) throw accessLevelMissing();
      const { url } = await connectableAuthFor(request)
        .api.oauth2Consent({ headers: request.headers, body: { accept: decision.allow, oauth_query: oauthQuery } })
        .catch((error: unknown) => {
          throw isBetterAuthError(error, "BAD_REQUEST") ? connectionRequestInvalid() : error;
        });
      if (decision.allow) await connectApp(database, actor, new URLSearchParams(oauthQuery).get("client_id")!, decision.access!);
      return url;
    },

    async authenticate(requestHeaders: Headers, required: Role = "member"): Promise<Actor> {
      const session = await currentSession(requestHeaders);
      if (session.workspaceId === null) throw new NoWorkspace();
      if (!roleAllows(session.role, required)) throw new Forbidden();
      return session;
    },
  };
}
