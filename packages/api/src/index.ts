import { createDatabase, combinedCalendar, createIdentity, keptCalendarLinks as keepCalendarLinks, linkedCalendar, signInProviders, type ActivityConnection, type ActivitySource, type BillingPort, type Calendar, type CheckVat, type ProviderKeys, type ReadActivity, type ReadCalendar, type ReadCalendarLink, type SignUpPolicy, type EmailTransport, type FetchHarvest, type FetchReferenceRates, type KeptActivity, type KeptCalendarLinks, type ListInstallations, type PeppolTransport } from "@huygen/domain";
import { ecbReferenceRates } from "./ecb";
import { errorResponse } from "./errors";
import { harvestAccount } from "./harvest";
import { healthRoutes } from "./routes/health";
import { clientRoutes } from "./routes/clients";
import { connectedAppRoutes } from "./routes/connected-apps";
import { accountRoutes } from "./routes/account";
import { providerCallbackRoutes, signInProviderRoutes } from "./routes/sign-in-providers";
import { activityRoutes } from "./routes/activity";
import { activityConnectionRoutes } from "./routes/activity-connections";
import { calendarRoutes } from "./routes/calendar";
import { calendarLinkRoutes } from "./routes/calendar-links";
import { calendarNameIn, readCalendarFeed } from "./calendar-feed";
import { calendarLinkReader } from "./calendar-link";
import { gitHubActivityReader } from "./github-activity";
import { linearActivityReader } from "./linear-activity";
import { gitHubInstallations } from "./github-installations";
import { googleCalendarReader } from "./google-calendar";
import { microsoftCalendarReader } from "./microsoft-calendar";
import { agentEventRoutes } from "./routes/agent-events";
import { agentSessionRoutes } from "./routes/agent-sessions";
import { agentTimeRoutes } from "./routes/agent-time";
import { machineRoutes } from "./routes/machines";
import { defaultAgentEventsPerMinute, machineGuard } from "./machine-guard";
import { identityRoutes } from "./routes/identity";
import { importRoutes } from "./routes/imports";
import { invoiceRoutes } from "./routes/invoices";
import { mcpRoutes } from "./mcp";
import { emailConfirmationRoutes } from "./routes/email-confirmation";
import { passwordResetRoutes } from "./routes/password-reset";
import { consentRoutes, oauthServerRoutes } from "./routes/oauth";
import { peppolRoutes } from "./routes/peppol";
import { planRoutes } from "./routes/plan";
import { recommandWebhookRoutes } from "./routes/recommand-webhook";
import { stripeWebhookRoutes } from "./routes/stripe-webhook";
import { profileRoutes } from "./routes/profile";
import { projectRoutes } from "./routes/projects";
import { statusRoutes } from "./routes/status";
import { taskRoutes } from "./routes/tasks";
import { teamRoutes } from "./routes/team";
import { timeEntryRoutes } from "./routes/time-entries";
import { timerRoutes } from "./routes/timer";
import { workspaceRoutes } from "./routes/workspace";
import { workspacesRoutes } from "./routes/workspaces";
import { createRouter } from "./router";
import { registerInvalidInput, registerMachineToken, registerPaidPlanNeeded } from "./schemas";
import { sessionGuard } from "./session-guard";
import { defaultSignUpAttemptsPerHour } from "./sign-up-configuration";
import { signUpLimit } from "./sign-up-limit";
import { stripeBilling } from "./stripe";
import type { StripeConfiguration } from "./stripe-configuration";
import { viesVatChecker } from "./vies";

export interface ApiOptions {
  databaseUrl: string;
  authSecret?: string | undefined;
  baseUrl?: string | undefined;
  signUp?: SignUpPolicy | undefined;
  signUpAttemptsPerHour?: number | undefined;
  agentEventsPerMinute?: number | undefined;
  checkVat?: CheckVat | undefined;
  viesUrl?: string | undefined;
  peppolTransport?: PeppolTransport | null | undefined;
  recommandWebhookSecret?: string | null | undefined;
  fetchReferenceRates?: FetchReferenceRates | undefined;
  emailTransport?: EmailTransport | null | undefined;
  fetchHarvest?: FetchHarvest | undefined;
  hosted?: boolean | undefined;
  stripe?: StripeConfiguration | null | undefined;
  billing?: BillingPort | undefined;
  freeAccessDays?: number | undefined;
  google?: ProviderKeys | null | undefined;
  microsoft?: ProviderKeys | null | undefined;
  github?: ProviderKeys | null | undefined;
  gitHubAppSlug?: string | null | undefined;
  linear?: ProviderKeys | null | undefined;
  listGitHubInstallations?: ListInstallations | undefined;
  readGitHubActivity?: ReadActivity | undefined;
  readLinearActivity?: ReadActivity | undefined;
  readGoogleCalendar?: ReadCalendar | undefined;
  readMicrosoftCalendar?: ReadCalendar | undefined;
  readCalendarLink?: ReadCalendarLink | undefined;
  calendar?: Calendar | null | undefined;
  activity?: ActivitySource | null | undefined;
  activityConnections?: ActivityConnection[] | null | undefined;
  keptActivity?: KeptActivity | undefined;
  keptCalendarLinks?: KeptCalendarLinks | undefined;
}

export function createApi({
  databaseUrl,
  authSecret,
  baseUrl,
  signUp,
  signUpAttemptsPerHour = defaultSignUpAttemptsPerHour,
  agentEventsPerMinute = defaultAgentEventsPerMinute,
  viesUrl,
  checkVat = viesVatChecker(fetch, viesUrl),
  peppolTransport = null,
  recommandWebhookSecret = null,
  fetchReferenceRates = ecbReferenceRates(),
  emailTransport = null,
  fetchHarvest = harvestAccount(),
  hosted = false,
  stripe = null,
  billing: givenBillingPort,
  freeAccessDays,
  google = null,
  microsoft = null,
  github = null,
  gitHubAppSlug = null,
  linear = null,
  listGitHubInstallations = gitHubInstallations(),
  readGitHubActivity = gitHubActivityReader(),
  readLinearActivity = linearActivityReader(),
  readGoogleCalendar = googleCalendarReader(),
  readMicrosoftCalendar = microsoftCalendarReader(),
  readCalendarLink = calendarLinkReader(),
  calendar = null,
  activity = null,
  activityConnections = null,
  keptActivity,
  keptCalendarLinks = keepCalendarLinks(),
}: ApiOptions) {
  const billing = stripe !== null;
  const billingPort = stripe === null ? null : (givenBillingPort ?? stripeBilling(stripe));
  const database = createDatabase(databaseUrl);
  const identity = createIdentity(database, { secret: authSecret, baseUrl, signUp, emailTransport, hosted, freeAccessDays, billing: billingPort, google, microsoft, github, gitHubAppSlug, linear, keptActivity, keptCalendarLinks });
  const api = createRouter();
  api.onError(errorResponse);
  registerInvalidInput(api.openAPIRegistry);
  registerPaidPlanNeeded(api.openAPIRegistry);
  const calendarLinkSource = { read: readCalendarLink, nameIn: calendarNameIn, feedIn: readCalendarFeed };
  const calendarSetUp = {
    calendar: combinedCalendar([
      calendar ?? identity.calendars({ google: readGoogleCalendar, microsoft: readMicrosoftCalendar }),
      linkedCalendar(database, calendarLinkSource, keptCalendarLinks),
    ]),
    connections: async (headers: Headers) => (calendar ? [{ provider: "google" as const, status: "connected" as const }] : identity.calendarConnections(headers)),
  };
  const suggestionSources = {
    activity: activity ?? identity.activity({ github: readGitHubActivity, linear: readLinearActivity }),
    calendar: calendarSetUp.calendar,
  };
  const connectionsOfUser = async (headers: Headers) => activityConnections ?? identity.activityConnections(headers, { github: listGitHubInstallations });
  const limitSignUp = signUpLimit(signUpAttemptsPerHour);
  api.use("/v1/sign-up", limitSignUp);
  api.use("/v1/invitations/:token/sign-up", limitSignUp);
  for (const provider of signInProviders) {
    api.use(`/v1/sign-up/${provider}`, limitSignUp);
    api.use(`/v1/invitations/:token/${provider}`, limitSignUp);
  }
  api.use("/v1/*", sessionGuard(identity));
  api.use("/v1/agent-events", machineGuard(database, agentEventsPerMinute));
  registerMachineToken(api.openAPIRegistry);
  api.route("/", healthRoutes(database));
  api.route("/", oauthServerRoutes(identity));
  api.route("/", providerCallbackRoutes(identity));
  api.route("/", mcpRoutes(database, identity, fetchReferenceRates, checkVat, { email: emailTransport, peppol: peppolTransport }, billing, suggestionSources));
  return api
    .route("/", identityRoutes(identity))
    .route("/", passwordResetRoutes(identity))
    .route("/", emailConfirmationRoutes(identity))
    .route("/", clientRoutes(database, checkVat, billing))
    .route("/", projectRoutes(database))
    .route("/", taskRoutes(database))
    .route("/", timeEntryRoutes(database))
    .route("/", timerRoutes(database))
    .route("/", calendarRoutes(database, identity, calendarSetUp))
    .route("/", calendarLinkRoutes(database, calendarLinkSource, keptCalendarLinks))
    .route("/", activityConnectionRoutes(identity, connectionsOfUser))
    .route("/", activityRoutes(database, suggestionSources))
    .route("/", invoiceRoutes(database, fetchReferenceRates, emailTransport))
    .route("/", workspaceRoutes(database, billingPort))
    .route("/", planRoutes(database, identity, billingPort))
    .route("/", stripeWebhookRoutes(database, billingPort, stripe?.webhookSecret ?? null))
    .route("/", peppolRoutes(database, peppolTransport, billing))
    .route("/", recommandWebhookRoutes(database, peppolTransport, recommandWebhookSecret))
    .route("/", statusRoutes(database))
    .route("/", consentRoutes(database, identity))
    .route("/", connectedAppRoutes(database))
    .route("/", importRoutes(database, fetchHarvest, billing))
    .route("/", teamRoutes(database, identity, emailTransport, billingPort))
    .route("/", profileRoutes(database))
    .route("/", machineRoutes(database, identity))
    .route("/", agentEventRoutes(database))
    .route("/", agentSessionRoutes(database))
    .route("/", agentTimeRoutes(database))
    .route("/", accountRoutes(identity))
    .route("/", workspacesRoutes(database, identity))
    .route("/", signInProviderRoutes(identity));
}

export type Api = ReturnType<typeof createApi>;
export { peppolTransportFrom, type PeppolEnvironment } from "./peppol-configuration";
export { ecbReferenceRates, referenceRatesFrom } from "./ecb";
export { harvestAccount, harvestAccountFrom } from "./harvest";
export { signUpAttemptsFrom, signUpPolicyFrom } from "./sign-up-configuration";
export { gitHubAppSlugFrom, gitHubSignInFrom, googleSignInFrom, linearConnectionFrom, microsoftSignInFrom } from "./sign-in-provider-configuration";
export { hostedFrom } from "./hosted-configuration";
export { stripeConfigurationFrom, type StripeConfiguration } from "./stripe-configuration";
export { stripeBillingFrom } from "./stripe";
export { freeAccessDaysFrom } from "./free-access-configuration";
export { browserLanguageOf } from "./browser-language";
export { linkedFromTheProfileOnly, providerNames, signInProviders, type ActivityConnection, type SignInProvider } from "@huygen/domain";
export { keptActivity, keptCalendarLinks, type KeptActivity, type KeptCalendarLinks } from "@huygen/domain";
export { emailTransportFrom, type EmailEnvironment } from "./email-configuration";
export { calendarFrom, calendarLinksFrom } from "./calendar-configuration";
export { activityConnectionsFrom, activityFrom } from "./activity-configuration";
export type { CalendarLinkRefusalReason } from "@huygen/domain";
