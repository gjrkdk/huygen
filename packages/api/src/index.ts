import { createDatabase, createIdentity, type Calendar, type CheckVat, type ReadGoogleCalendar, type GoogleKeys, type SignUpPolicy, type EmailTransport, type FetchHarvest, type FetchReferenceRates, type PeppolTransport } from "@huygen/domain";
import { ecbReferenceRates } from "./ecb";
import { errorResponse } from "./errors";
import { harvestAccount } from "./harvest";
import { healthRoutes } from "./routes/health";
import { clientRoutes } from "./routes/clients";
import { connectedAppRoutes } from "./routes/connected-apps";
import { accountRoutes } from "./routes/account";
import { googleCallbackRoutes, googleRoutes } from "./routes/google";
import { calendarRoutes } from "./routes/calendar";
import { googleCalendarReader } from "./google-calendar";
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
import { registerInvalidInput } from "./schemas";
import { sessionGuard } from "./session-guard";
import { defaultSignUpAttemptsPerHour } from "./sign-up-configuration";
import { signUpLimit } from "./sign-up-limit";
import type { StripeConfiguration } from "./stripe-configuration";
import { viesVatChecker } from "./vies";

export interface ApiOptions {
  databaseUrl: string;
  authSecret?: string | undefined;
  baseUrl?: string | undefined;
  signUp?: SignUpPolicy | undefined;
  signUpAttemptsPerHour?: number | undefined;
  checkVat?: CheckVat | undefined;
  viesUrl?: string | undefined;
  peppolTransport?: PeppolTransport | null | undefined;
  recommandWebhookSecret?: string | null | undefined;
  fetchReferenceRates?: FetchReferenceRates | undefined;
  emailTransport?: EmailTransport | null | undefined;
  fetchHarvest?: FetchHarvest | undefined;
  hosted?: boolean | undefined;
  stripe?: StripeConfiguration | null | undefined;
  google?: GoogleKeys | null | undefined;
  readGoogleCalendar?: ReadGoogleCalendar | undefined;
  calendar?: Calendar | null | undefined;
}

export function createApi({
  databaseUrl,
  authSecret,
  baseUrl,
  signUp,
  signUpAttemptsPerHour = defaultSignUpAttemptsPerHour,
  viesUrl,
  checkVat = viesVatChecker(fetch, viesUrl),
  peppolTransport = null,
  recommandWebhookSecret = null,
  fetchReferenceRates = ecbReferenceRates(),
  emailTransport = null,
  fetchHarvest = harvestAccount(),
  hosted = false,
  stripe = null,
  google = null,
  readGoogleCalendar = googleCalendarReader(),
  calendar = null,
}: ApiOptions) {
  const database = createDatabase(databaseUrl);
  const identity = createIdentity(database, { secret: authSecret, baseUrl, signUp, emailTransport, hosted, google });
  const api = createRouter();
  api.onError(errorResponse);
  registerInvalidInput(api.openAPIRegistry);
  const calendarSetUp = calendar
    ? { calendar, connections: async () => [{ provider: "google" as const, status: "connected" as const }] }
    : { calendar: google && baseUrl ? identity.googleCalendar(readGoogleCalendar) : null, connections: (headers: Headers) => identity.calendarConnections(headers) };
  const limitSignUp = signUpLimit(signUpAttemptsPerHour);
  api.use("/v1/sign-up", limitSignUp);
  api.use("/v1/invitations/:token/sign-up", limitSignUp);
  api.use("/v1/sign-up/google", limitSignUp);
  api.use("/v1/invitations/:token/google", limitSignUp);
  api.use("/v1/*", sessionGuard(identity));
  api.route("/", healthRoutes(database));
  api.route("/", oauthServerRoutes(identity));
  api.route("/", googleCallbackRoutes(identity));
  api.route("/", mcpRoutes(database, identity, fetchReferenceRates, checkVat, { email: emailTransport, peppol: peppolTransport }));
  return api
    .route("/", identityRoutes(identity))
    .route("/", googleRoutes(identity))
    .route("/", passwordResetRoutes(identity))
    .route("/", emailConfirmationRoutes(identity))
    .route("/", clientRoutes(database, checkVat))
    .route("/", projectRoutes(database))
    .route("/", taskRoutes(database))
    .route("/", timeEntryRoutes(database))
    .route("/", timerRoutes(database))
    .route("/", calendarRoutes(database, identity, calendarSetUp))
    .route("/", invoiceRoutes(database, fetchReferenceRates, emailTransport))
    .route("/", workspaceRoutes(database))
    .route("/", planRoutes(database, stripe !== null))
    .route("/", peppolRoutes(database, peppolTransport))
    .route("/", recommandWebhookRoutes(database, peppolTransport, recommandWebhookSecret))
    .route("/", statusRoutes(database))
    .route("/", consentRoutes(database, identity))
    .route("/", connectedAppRoutes(database))
    .route("/", importRoutes(database, fetchHarvest))
    .route("/", teamRoutes(database, identity, emailTransport))
    .route("/", profileRoutes(database))
    .route("/", accountRoutes(identity))
    .route("/", workspacesRoutes(database, identity));
}

export type Api = ReturnType<typeof createApi>;
export { peppolTransportFrom, type PeppolEnvironment } from "./peppol-configuration";
export { ecbReferenceRates, referenceRatesFrom } from "./ecb";
export { harvestAccount, harvestAccountFrom } from "./harvest";
export { signUpAttemptsFrom, signUpPolicyFrom } from "./sign-up-configuration";
export { googleSignInFrom } from "./google-configuration";
export { hostedFrom } from "./hosted-configuration";
export { stripeConfigurationFrom, type StripeConfiguration } from "./stripe-configuration";
export { browserLanguageOf } from "./browser-language";
export { emailTransportFrom, type EmailEnvironment } from "./email-configuration";
export { calendarFrom } from "./calendar-configuration";
