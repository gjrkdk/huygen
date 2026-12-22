import { requireMcpAuth } from "@better-auth/mcp";
import { and, asMemberUser, eq, isNull, members, sessions, users, type CalendarProvider, type Database, type Role, type Transaction } from "@huygen/db";
import { createEmailVerificationToken } from "better-auth/api";
import { activitySetUpOf, calendarProvidersOn, createBetterAuth, createConnectableAuth, isBetterAuthError, mcpResource, providersOn, type IdentityOptions } from "./better-auth";
import {
  ProviderNotSetUp,
  providerSignUpHooks,
  signInMethodsOf,
  signInProviders,
  signUpState,
  unlinkProvider,
  type ProviderSignUpIntent,
  type SignInProvider,
} from "./social-sign-in";
import { InvalidInput, rejectInvalid } from "../invalid-input";
import { combinedActivity, type ActivityProvider } from "../tracking/activity/activity-source";
import { keptActivity } from "../tracking/activity/kept-activity";
import { combinedCalendar } from "../tracking/calendar/calendar";
import {
  activityConnectionsOf,
  activityKeysOf,
  activityProviderIdOf,
  activityProviderOfProviderId,
  connectedActivities,
  ConnectionNotSetUp,
  disconnectActivity,
  type ActivityConnection,
  type ActivityReaders,
  type InstallationReaders,
} from "./activity-connections";
import { revokeEveryGrant } from "./grant-revocation";
import { calendarOfProviderId, calendarProviderIdOf, calendarStatusOf, connectedCalendarOf, disconnectCalendar, type CalendarConnection, type CalendarReaders } from "./calendar-connections";
import {
  emailConfirmationLinkValidSeconds,
  emailConfirmationMessage,
  emailConfirmationResent,
  emailConfirmationSent,
  EmailAlreadyConfirmed,
  EmailConfirmationLinkInvalid,
  EmailConfirmationNotUsed,
  EmailNotConfirmed,
  type EmailConfirmation,
  type EmailConfirmationRequest,
} from "./email-confirmation";
import {
  passwordResetMessage,
  passwordResetRequested,
  PasswordResetLinkInvalid,
  PasswordResetNotSetUp,
  type NewPassword,
  type PasswordResetRequest,
} from "./password-reset";
import { systemEmail, type SystemEmailSending } from "./system-email";
import type { Email, EmailTransport } from "../billing/email-transport";
import { acceptInvitation, openInvitation, refuseAnotherAddress } from "./invitations";
import { roleAllows } from "./roles";
import { anAccountExists, defaultSignUpPolicy, oneFirstSignUpAtATime } from "./sign-up-policy";
import { accessLevelMissing, accessOfAppToken, connectApp, type AccessLevel } from "./connected-apps";
import { deleteAccount, previewAccountDeletion, type AccountDeletionRequest } from "./delete-account";
import { defaultFreeAccessDays } from "./workspace-plan";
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
  billing?: boolean | undefined;
}

export type WorkspaceMember = Pick<Actor, "workspaceId" | "userId">;

export interface Credentials {
  email: string;
  password: string;
}

export interface NewAccount extends Credentials {
  name: string;
  agreedToTerms?: boolean | undefined;
}

export interface InvitedSignUp extends NewAccount {
  token: string;
}

export interface InvitedSignIn extends Credentials {
  token: string;
}

const noWorkspace = { workspaceId: null, role: null } as const;

const maxNameLength = 100;

export interface ProviderSignUp {
  agreedToTerms?: boolean | undefined;
  next?: string | undefined;
}

export interface ProviderSignIn {
  next?: string | undefined;
}

export interface ProviderRedirect {
  redirectTo: string;
  sessionCookies: string[];
}

const startPath = "/time";

function providerRedirect(headers: Headers, redirectTo: string): ProviderRedirect {
  return { redirectTo, sessionCookies: headers.getSetCookie() };
}

function samePath(next: string | undefined) {
  if (!next?.startsWith("/") || next.startsWith("//") || next.includes("\\")) return startPath;
  return next;
}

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

function sendWithoutRevealingTheAccount(transport: EmailTransport, email: Email, failure: string) {
  void transport.send(email).catch((error: unknown) => {
    console.error(failure, error);
  });
}

function signUpThroughBetterAuth(transaction: Transaction, options: IdentityOptions, { email, password }: Credentials, name: string) {
  return createBetterAuth(transaction, options)
    .api.signUpEmail({ body: { email, password, name }, returnHeaders: true })
    .catch((error: unknown) => {
      throw isBetterAuthError(error, "UNPROCESSABLE_ENTITY") ? emailTaken() : error;
    });
}

function momentOfAgreementOrRefuse({ agreedToTerms }: Pick<NewAccount, "agreedToTerms">, hosted: boolean, now: Date) {
  if (!hosted) return null;
  rejectInvalid<"agreedToTerms">({ agreedToTerms: agreedToTerms ? undefined : "Agree to the terms and the privacy statement to sign up." });
  return now;
}

async function recordAgreement(transaction: Transaction, userId: string, agreedToTermsAt: Date | null) {
  if (agreedToTermsAt) await transaction.update(users).set({ agreedToTermsAt }).where(eq(users.id, userId));
}

async function confirmAddress(transaction: Transaction, email: string) {
  await transaction.update(users).set({ emailVerified: true }).where(eq(users.email, email.toLowerCase()));
}

function cookieHeaders(sessionCookies: string[]) {
  return new Headers({ cookie: sessionCookies.map((cookie) => cookie.split(";")[0]).join("; ") });
}

export function createIdentity(database: Database, options: IdentityOptions) {
  const signUpPolicy = options.signUp ?? defaultSignUpPolicy;
  const hosted = options.hosted ?? false;
  const freeAccessDays = options.freeAccessDays ?? defaultFreeAccessDays;
  const billing = options.billing ?? null;
  const withBilling = <Acting extends Actor>(actor: Acting): Acting => (billing ? { ...actor, billing: true } : actor);
  const activitySetUp = activitySetUpOf(options);
  const kept = options.keptActivity ?? keptActivity();
  const auth = createBetterAuth(database, options, undefined, providerSignUpHooks(database, signUpPolicy, hosted, freeAccessDays, billing, activitySetUp, kept));
  const providers = providersOn(options);
  const calendarProvidersInUse = calendarProvidersOn(options);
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

  function systemEmailSetUp() {
    const { emailTransport, baseUrl } = options;
    return emailTransport && baseUrl ? { transport: emailTransport, appUrl: baseUrl } : null;
  }

  function refuseUnlessPasswordResetIsSetUp() {
    const setUp = systemEmailSetUp();
    if (!setUp) throw new PasswordResetNotSetUp();
    return setUp;
  }

  function emailConfirmationSetUp() {
    return signUpPolicy === "open" ? systemEmailSetUp() : null;
  }

  function refuseUnlessEmailConfirmationIsUsed() {
    const setUp = emailConfirmationSetUp();
    if (!setUp) throw new EmailConfirmationNotUsed();
    return setUp;
  }

  async function sendEmailConfirmation(user: { id: string; email: string }, language: SystemEmailSending["language"]) {
    const { transport, appUrl } = refuseUnlessEmailConfirmationIsUsed();
    const { secret } = await auth.$context;
    const token = await createEmailVerificationToken(secret, user.email, undefined, emailConfirmationLinkValidSeconds, { userId: user.id });
    sendWithoutRevealingTheAccount(
      transport,
      systemEmail(transport, user.email, emailConfirmationMessage(language, appUrl, token)),
      "An email to confirm an address could not be sent:",
    );
  }

  async function signedInSession(userId: string, email: string, sessionToken: string, sessionCookies: string[]): Promise<SignedInSession> {
    const membership = await lastUsedWorkspace(database, userId, sessionToken);
    return { session: { userId, email, ...(membership ?? noWorkspace) }, sessionCookies };
  }

  async function refuseClosedSignUp(transaction: Transaction) {
    if (signUpPolicy === "open") return;
    await oneFirstSignUpAtATime(transaction);
    if (await anAccountExists(transaction)) throw new SignUpClosed();
  }

  function refuseUnlessOn(provider: SignInProvider) {
    if (!providers.includes(provider)) throw new ProviderNotSetUp(provider);
  }

  function requireActivityKeys(provider: ActivityProvider) {
    const keys = activityKeysOf(activitySetUp, provider);
    if (!keys) throw new ConnectionNotSetUp(provider);
    return keys;
  }

  function pageOf(path: string, provider: SignInProvider) {
    return `${path}?${new URLSearchParams({ provider })}`;
  }

  async function redirectToProvider(
    provider: SignInProvider,
    body: { callbackURL: string; errorCallbackURL: string; requestSignUp?: boolean; additionalData?: Record<string, unknown> },
  ): Promise<ProviderRedirect> {
    refuseUnlessOn(provider);
    const { headers, response } = await auth.api.signInSocial({
      body: { provider, disableRedirect: true, ...body, errorCallbackURL: pageOf(body.errorCallbackURL, provider) },
      returnHeaders: true,
    });
    return providerRedirect(headers, response.url!);
  }

  function intentToSignUp(agreedToTerms: boolean | undefined, invitation: string | null): ProviderSignUpIntent {
    const agreedToTermsAt = momentOfAgreementOrRefuse({ agreedToTerms }, hosted, new Date());
    return { agreedToTermsAt: agreedToTermsAt?.toISOString() ?? null, invitation };
  }

  function providerOfCallback(request: Request) {
    const provider = new URL(request.url).pathname.split("/").at(-1);
    return signInProviders.find((known) => known === provider);
  }

  return {
    signInProviders(): SignInProvider[] {
      return providers;
    },

    async startProviderSignUp(provider: SignInProvider, { agreedToTerms, next }: ProviderSignUp) {
      refuseUnlessOn(provider);
      const intent = intentToSignUp(agreedToTerms, null);
      if (signUpPolicy !== "open" && (await anAccountExists(database))) throw new SignUpClosed();
      return redirectToProvider(provider, {
        callbackURL: samePath(next),
        errorCallbackURL: "/sign-up",
        requestSignUp: true,
        additionalData: signUpState(intent),
      });
    },

    async startProviderSignIn(provider: SignInProvider, { next }: ProviderSignIn) {
      return redirectToProvider(provider, { callbackURL: samePath(next), errorCallbackURL: "/sign-in" });
    },

    async startProviderInvitedSignUp(
      provider: SignInProvider,
      token: string,
      { agreedToTerms }: Pick<ProviderSignUp, "agreedToTerms">,
      now = new Date(),
    ) {
      refuseUnlessOn(provider);
      const intent = intentToSignUp(agreedToTerms, token);
      await database.transaction((transaction) => openInvitation(transaction, token, now));
      const invitationPath = `/invitations/${encodeURIComponent(token)}`;
      return redirectToProvider(provider, {
        callbackURL: startPath,
        errorCallbackURL: invitationPath,
        requestSignUp: true,
        additionalData: signUpState(intent),
      });
    },

    async startLinkingProvider(provider: SignInProvider, requestHeaders: Headers): Promise<ProviderRedirect> {
      refuseUnlessOn(provider);
      await sessionOf(requestHeaders);
      const { headers, response } = await auth.api.linkSocialAccount({
        headers: requestHeaders,
        body: { provider, callbackURL: "/profile", errorCallbackURL: pageOf("/profile", provider), disableRedirect: true },
        returnHeaders: true,
      });
      return providerRedirect(headers, response.url);
    },

    async startConnectingCalendar(provider: CalendarProvider, requestHeaders: Headers): Promise<ProviderRedirect> {
      refuseUnlessOn(provider);
      const { user } = await sessionOf(requestHeaders);
      const providerId = calendarProviderIdOf(provider);
      const { headers, response } = await auth.api.linkSocialAccount({
        headers: requestHeaders,
        body: {
          provider: providerId,
          callbackURL: "/profile",
          errorCallbackURL: `/profile?provider=${providerId}`,
          loginHint: user.email,
          disableRedirect: true,
        },
        returnHeaders: true,
      });
      return providerRedirect(headers, response.url);
    },

    async calendarConnections(requestHeaders: Headers): Promise<CalendarConnection[]> {
      const { user } = await sessionOf(requestHeaders);
      return Promise.all(calendarProvidersInUse.map(async (provider) => ({ provider, status: await calendarStatusOf(database, provider, user.id) })));
    },

    async disconnectCalendar(provider: CalendarProvider, requestHeaders: Headers) {
      refuseUnlessOn(provider);
      const { user } = await sessionOf(requestHeaders);
      await disconnectCalendar(database, provider, user.id);
    },

    calendars(readers: CalendarReaders) {
      return calendarProvidersInUse.length === 0
        ? null
        : combinedCalendar(calendarProvidersInUse.map((provider) => connectedCalendarOf(database, provider, options[provider]!, readers[provider])));
    },

    async startConnectingActivity(provider: ActivityProvider, requestHeaders: Headers): Promise<ProviderRedirect> {
      requireActivityKeys(provider);
      await sessionOf(requestHeaders);
      const providerId = activityProviderIdOf(provider);
      const { headers, response } = await auth.api.linkSocialAccount({
        headers: requestHeaders,
        body: { provider: providerId, callbackURL: "/profile", errorCallbackURL: `/profile?provider=${providerId}`, disableRedirect: true },
        returnHeaders: true,
      });
      return providerRedirect(headers, response.url);
    },

    async activityConnections(requestHeaders: Headers, installations: InstallationReaders): Promise<ActivityConnection[]> {
      const { user } = await sessionOf(requestHeaders);
      return activityConnectionsOf(database, activitySetUp, user.id, installations);
    },

    activity(readers: ActivityReaders) {
      const activities = connectedActivities(database, activitySetUp, readers);
      return activities.length === 0 ? null : combinedActivity(activities.map(kept.keeping));
    },

    async disconnectActivity(provider: ActivityProvider, requestHeaders: Headers) {
      const keys = requireActivityKeys(provider);
      const { user } = await sessionOf(requestHeaders);
      await disconnectActivity(database, kept, provider, keys, user.id);
    },

    async signInMethods(requestHeaders: Headers) {
      const { user } = await sessionOf(requestHeaders);
      return signInMethodsOf(database, user.id);
    },

    async unlinkProvider(provider: SignInProvider, requestHeaders: Headers) {
      const { user } = await sessionOf(requestHeaders);
      await unlinkProvider(database, user.id, provider);
    },

    handleProviderCallback(request: Request) {
      const providerId = new URL(request.url).pathname.split("/").at(-1) ?? "";
      const activity = activityProviderOfProviderId(providerId);
      if (activity) return activityKeysOf(activitySetUp, activity) ? auth.handler(request) : new Response(null, { status: 404 });
      const calendar = calendarOfProviderId(providerId);
      if (calendar) {
        refuseUnlessOn(calendar);
        return auth.handler(request);
      }
      const provider = providerOfCallback(request);
      if (!provider) return new Response(null, { status: 404 });
      refuseUnlessOn(provider);
      return auth.handler(request);
    },

    async signUpIsOpen() {
      return signUpPolicy === "open" || !(await anAccountExists(database));
    },

    confirmsEmailAddresses() {
      return emailConfirmationSetUp() !== null;
    },

    async signUp(account: NewAccount): Promise<SignedIn> {
      if (emailConfirmationSetUp()) throw new Error("This server confirms email addresses: sign up with signUpAndSendConfirmation.");
      const validName = validatedName(account.name);
      return database.transaction(async (transaction) => {
        await refuseClosedSignUp(transaction);
        const agreedToTermsAt = momentOfAgreementOrRefuse(account, hosted, new Date());
        const { headers, response } = await signUpThroughBetterAuth(transaction, options, account, validName);
        await recordAgreement(transaction, response.user.id, agreedToTermsAt);
        await confirmAddress(transaction, response.user.email);
        const actor = await createOwnedWorkspace(transaction, response.user, response.token!, null, freeAccessDays);
        return { actor, sessionCookies: headers.getSetCookie() };
      });
    },

    async signUpAndSendConfirmation(account: NewAccount, { language }: SystemEmailSending) {
      refuseUnlessEmailConfirmationIsUsed();
      const validName = validatedName(account.name);
      const agreedToTermsAt = momentOfAgreementOrRefuse(account, hosted, new Date());
      const user = await database.transaction(async (transaction) => {
        const { response } = await signUpThroughBetterAuth(transaction, options, account, validName);
        await recordAgreement(transaction, response.user.id, agreedToTermsAt);
        await createOwnedWorkspace(transaction, response.user, response.token!, null, freeAccessDays);
        await transaction.delete(sessions).where(eq(sessions.token, response.token!));
        return response.user;
      });
      await sendEmailConfirmation(user, language);
      return emailConfirmationSent;
    },

    async resendEmailConfirmation({ email }: EmailConfirmationRequest, { language }: SystemEmailSending) {
      refuseUnlessEmailConfirmationIsUsed();
      const [user] = await database
        .select({ id: users.id, email: users.email, confirmed: users.emailVerified })
        .from(users)
        .where(eq(users.email, email.toLowerCase()));
      if (user && !user.confirmed) await sendEmailConfirmation(user, language);
      return emailConfirmationResent;
    },

    async confirmEmail({ token }: EmailConfirmation): Promise<SignedInSession> {
      refuseUnlessEmailConfirmationIsUsed();
      const { headers } = await auth.api.verifyEmail({ query: { token }, returnHeaders: true }).catch((error: unknown) => {
        throw isBetterAuthError(error, "UNAUTHORIZED") ? new EmailConfirmationLinkInvalid() : error;
      });
      const sessionCookies = headers.getSetCookie();
      const alreadyConfirmed = sessionCookies.length === 0;
      if (alreadyConfirmed) throw new EmailAlreadyConfirmed();
      const { user, token: sessionToken } = await sessionOf(cookieHeaders(sessionCookies));
      return signedInSession(user.id, user.email, sessionToken, sessionCookies);
    },

    async signUpThroughInvitation({ token, name, email, password, agreedToTerms }: InvitedSignUp, now = new Date()): Promise<SignedIn> {
      const validName = validatedName(name);
      const agreedToTermsAt = momentOfAgreementOrRefuse({ agreedToTerms }, hosted, now);
      return database.transaction(async (transaction) => {
        const invitation = await openInvitation(transaction, token, now);
        refuseAnotherAddress(invitation, email, "Sign up");
        const { headers, response } = await signUpThroughBetterAuth(transaction, options, { email, password }, validName);
        await recordAgreement(transaction, response.user.id, agreedToTermsAt);
        await confirmAddress(transaction, response.user.email);
        const actor = await acceptInvitation(transaction, invitation, response.user, now, billing);
        await holdWorkspaceInSession(transaction, actor.userId, response.token!, actor.workspaceId);
        return { actor, sessionCookies: headers.getSetCookie() };
      });
    },

    async signInThroughInvitation({ token, email, password }: InvitedSignIn, now = new Date()): Promise<SignedIn> {
      return database.transaction(async (transaction) => {
        const invitation = await openInvitation(transaction, token, now);
        refuseAnotherAddress(invitation, email, "Sign in");
        await confirmAddress(transaction, email);
        const { headers, response } = await createBetterAuth(transaction, options)
          .api.signInEmail({ body: { email, password }, returnHeaders: true })
          .catch((error: unknown) => {
            throw isBetterAuthError(error, "UNAUTHORIZED") ? new InvalidCredentials() : error;
          });
        const actor = await acceptInvitation(transaction, invitation, response.user, now, billing);
        await holdWorkspaceInSession(transaction, actor.userId, response.token, actor.workspaceId);
        return { actor, sessionCookies: headers.getSetCookie() };
      });
    },

    async acceptInvitation(requestHeaders: Headers, token: string, now = new Date()): Promise<Actor> {
      const session = await sessionOf(requestHeaders);
      return database.transaction(async (transaction) => {
        const invitation = await openInvitation(transaction, token, now);
        refuseAnotherAddress(invitation, session.user.email, "Sign in");
        const actor = await acceptInvitation(transaction, invitation, session.user, now, billing);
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
      return database.transaction((transaction) => createOwnedWorkspace(transaction, user, token, name, freeAccessDays));
    },

    async signIn({ email, password }: Credentials): Promise<SignedInSession> {
      const { headers, response } = await database.transaction(async (transaction) => {
        const signedIn = await createBetterAuth(transaction, options)
          .api.signInEmail({ body: { email, password }, returnHeaders: true })
          .catch((error: unknown) => {
            throw isBetterAuthError(error, "UNAUTHORIZED") ? new InvalidCredentials() : error;
          });
        if (emailConfirmationSetUp() && !signedIn.response.user.emailVerified) throw new EmailNotConfirmed();
        return signedIn;
      });
      return signedInSession(response.user.id, response.user.email, response.token, headers.getSetCookie());
    },

    session: currentSession,

    passwordResetIsAvailable() {
      return systemEmailSetUp() !== null;
    },

    async requestPasswordReset({ email }: PasswordResetRequest, { language }: SystemEmailSending) {
      const { transport, appUrl } = refuseUnlessPasswordResetIsSetUp();
      await createBetterAuth(database, options, async ({ user, token }) => {
        sendWithoutRevealingTheAccount(
          transport,
          systemEmail(transport, user.email, passwordResetMessage(language, appUrl, token)),
          "A password reset email could not be sent:",
        );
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

    async accountDeletion(requestHeaders: Headers) {
      const { user } = await sessionOf(requestHeaders);
      return previewAccountDeletion(database, user.id);
    },

    async deleteAccount(requestHeaders: Headers, request: AccountDeletionRequest, channel?: Channel) {
      const { user } = await sessionOf(requestHeaders);
      const grants = await deleteAccount(database, { userId: user.id, email: user.email, channel }, request, { billing });
      kept.forget(user.id);
      await revokeEveryGrant(grants, options);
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
            return handler(verified, { actor: withBilling({ ...actor, channel: { source: "mcp", app: connection.app } }), access: connection.access });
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
      return withBilling(session);
    },
  };
}
