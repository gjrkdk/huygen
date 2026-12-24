import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  customType,
  date,
  foreignKey,
  index,
  integer,
  jsonb,
  numeric,
  pgTable,
  primaryKey,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

const createdAt = () => timestamp("created_at", { withTimezone: true }).notNull().defaultNow();
const updatedAt = () =>
  timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date());

export const users = pgTable("users", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  email: text("email").notNull().unique(),
  emailVerified: boolean("email_verified").notNull().default(false),
  image: text("image"),
  agreedToTermsAt: timestamp("agreed_to_terms_at", { withTimezone: true }),
  deletedAt: timestamp("deleted_at", { withTimezone: true }),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

export const sessions = pgTable(
  "sessions",
  {
    id: text("id").primaryKey(),
    token: text("token").notNull().unique(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    ipAddress: text("ip_address"),
    userAgent: text("user_agent"),
    currentWorkspaceId: uuid("current_workspace_id"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [index("sessions_user_id_index").on(table.userId)],
);

export const accounts = pgTable(
  "accounts",
  {
    id: text("id").primaryKey(),
    accountId: text("account_id").notNull(),
    providerId: text("provider_id").notNull(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    accessToken: text("access_token"),
    refreshToken: text("refresh_token"),
    idToken: text("id_token"),
    accessTokenExpiresAt: timestamp("access_token_expires_at", { withTimezone: true }),
    refreshTokenExpiresAt: timestamp("refresh_token_expires_at", { withTimezone: true }),
    scope: text("scope"),
    password: text("password"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [index("accounts_user_id_index").on(table.userId)],
);

export const verifications = pgTable(
  "verifications",
  {
    id: text("id").primaryKey(),
    identifier: text("identifier").notNull(),
    value: text("value").notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [index("verifications_identifier_index").on(table.identifier)],
);

export const jwks = pgTable("jwks", {
  id: text("id").primaryKey(),
  publicKey: text("public_key").notNull(),
  privateKey: text("private_key").notNull(),
  alg: text("alg"),
  crv: text("crv"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull(),
  expiresAt: timestamp("expires_at", { withTimezone: true }),
});

export const oauthClients = pgTable(
  "oauth_clients",
  {
    id: text("id").primaryKey(),
    clientId: text("client_id").notNull().unique(),
    clientSecret: text("client_secret"),
    clientDiscoveryId: text("client_discovery_id"),
    disabled: boolean("disabled").default(false),
    skipConsent: boolean("skip_consent"),
    enableEndSession: boolean("enable_end_session"),
    subjectType: text("subject_type"),
    scopes: text("scopes").array(),
    clientCredentialsScopes: text("client_credentials_scopes").array().default(sql`'{}'::text[]`),
    userId: text("user_id").references(() => users.id, { onDelete: "cascade" }),
    name: text("name"),
    uri: text("uri"),
    icon: text("icon"),
    contacts: text("contacts").array(),
    tos: text("tos"),
    policy: text("policy"),
    softwareId: text("software_id"),
    softwareVersion: text("software_version"),
    softwareStatement: text("software_statement"),
    redirectUris: text("redirect_uris").array().notNull(),
    postLogoutRedirectUris: text("post_logout_redirect_uris").array(),
    backchannelLogoutUri: text("backchannel_logout_uri"),
    backchannelLogoutSessionRequired: boolean("backchannel_logout_session_required"),
    tokenEndpointAuthMethod: text("token_endpoint_auth_method"),
    applicationType: text("application_type"),
    jwks: text("jwks"),
    jwksUri: text("jwks_uri"),
    grantTypes: text("grant_types").array(),
    responseTypes: text("response_types").array(),
    requirePKCE: boolean("require_pkce"),
    dpopBoundAccessTokens: boolean("dpop_bound_access_tokens").default(false),
    referenceId: text("reference_id"),
    metadata: jsonb("metadata"),
    createdAt: timestamp("created_at", { withTimezone: true }),
    updatedAt: timestamp("updated_at", { withTimezone: true }),
  },
  (table) => [index("oauth_clients_user_id_index").on(table.userId)],
);

export const oauthResources = pgTable("oauth_resources", {
  id: text("id").primaryKey(),
  identifier: text("identifier").notNull().unique(),
  name: text("name").notNull(),
  accessTokenTtl: integer("access_token_ttl"),
  refreshTokenTtl: integer("refresh_token_ttl"),
  signingAlgorithm: text("signing_algorithm"),
  signingKeyId: text("signing_key_id"),
  allowedScopes: text("allowed_scopes").array(),
  customClaims: jsonb("custom_claims"),
  dpopBoundAccessTokensRequired: boolean("dpop_bound_access_tokens_required").default(false),
  disabled: boolean("disabled").default(false),
  policyVersion: integer("policy_version").default(1),
  metadata: jsonb("metadata"),
  createdAt: timestamp("created_at", { withTimezone: true }),
  updatedAt: timestamp("updated_at", { withTimezone: true }),
});

export const oauthClientResources = pgTable(
  "oauth_client_resources",
  {
    id: text("id").primaryKey(),
    clientId: text("client_id")
      .notNull()
      .references(() => oauthClients.clientId, { onDelete: "cascade" }),
    resourceId: text("resource_id")
      .notNull()
      .references(() => oauthResources.identifier, { onDelete: "cascade" }),
    metadata: jsonb("metadata"),
    createdAt: timestamp("created_at", { withTimezone: true }),
  },
  (table) => [
    uniqueIndex("oauth_client_resources_client_id_resource_id_index").on(table.clientId, table.resourceId),
    index("oauth_client_resources_resource_id_index").on(table.resourceId),
  ],
);

export const oauthRefreshTokens = pgTable(
  "oauth_refresh_tokens",
  {
    id: text("id").primaryKey(),
    token: text("token").notNull().unique(),
    clientId: text("client_id")
      .notNull()
      .references(() => oauthClients.clientId, { onDelete: "cascade" }),
    sessionId: text("session_id").references(() => sessions.id, { onDelete: "set null" }),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    referenceId: text("reference_id"),
    authorizationCodeId: text("authorization_code_id"),
    resources: text("resources").array(),
    requestedUserInfoClaims: text("requested_user_info_claims").array(),
    scopes: text("scopes").array().notNull(),
    authTime: timestamp("auth_time", { withTimezone: true }),
    confirmation: jsonb("confirmation"),
    rotatedAt: timestamp("rotated_at", { withTimezone: true }),
    rotationReplayResponse: text("rotation_replay_response"),
    rotationReplayExpiresAt: timestamp("rotation_replay_expires_at", { withTimezone: true }),
    revoked: timestamp("revoked", { withTimezone: true }),
    expiresAt: timestamp("expires_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }),
  },
  (table) => [
    index("oauth_refresh_tokens_client_id_index").on(table.clientId),
    index("oauth_refresh_tokens_session_id_index").on(table.sessionId),
    index("oauth_refresh_tokens_user_id_index").on(table.userId),
    index("oauth_refresh_tokens_authorization_code_id_index").on(table.authorizationCodeId),
  ],
);

export const oauthAccessTokens = pgTable(
  "oauth_access_tokens",
  {
    id: text("id").primaryKey(),
    token: text("token").unique(),
    clientId: text("client_id")
      .notNull()
      .references(() => oauthClients.clientId, { onDelete: "cascade" }),
    sessionId: text("session_id").references(() => sessions.id, { onDelete: "set null" }),
    userId: text("user_id").references(() => users.id, { onDelete: "cascade" }),
    referenceId: text("reference_id"),
    authorizationCodeId: text("authorization_code_id"),
    refreshId: text("refresh_id").references(() => oauthRefreshTokens.id, { onDelete: "cascade" }),
    resources: text("resources").array(),
    requestedUserInfoClaims: text("requested_user_info_claims").array(),
    scopes: text("scopes").array().notNull(),
    confirmation: jsonb("confirmation"),
    revoked: timestamp("revoked", { withTimezone: true }),
    expiresAt: timestamp("expires_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }),
  },
  (table) => [
    index("oauth_access_tokens_client_id_index").on(table.clientId),
    index("oauth_access_tokens_session_id_index").on(table.sessionId),
    index("oauth_access_tokens_user_id_index").on(table.userId),
    index("oauth_access_tokens_authorization_code_id_index").on(table.authorizationCodeId),
    index("oauth_access_tokens_refresh_id_index").on(table.refreshId),
  ],
);

export const oauthConsents = pgTable(
  "oauth_consents",
  {
    id: text("id").primaryKey(),
    clientId: text("client_id")
      .notNull()
      .references(() => oauthClients.clientId, { onDelete: "cascade" }),
    userId: text("user_id").references(() => users.id, { onDelete: "cascade" }),
    referenceId: text("reference_id"),
    resources: text("resources").array(),
    requestedUserInfoClaims: text("requested_user_info_claims").array(),
    scopes: text("scopes").array().notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }),
    updatedAt: timestamp("updated_at", { withTimezone: true }),
  },
  (table) => [
    index("oauth_consents_client_id_index").on(table.clientId),
    index("oauth_consents_user_id_index").on(table.userId),
  ],
);

export const oauthClientAssertions = pgTable("oauth_client_assertions", {
  id: text("id").primaryKey(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
});

export const roles = ["owner", "admin", "member"] as const;

export const accessLevels = ["full", "read_only"] as const;

export type AccessLevel = (typeof accessLevels)[number];


export type Role = (typeof roles)[number];

export const invoiceRoundingSteps = [6, 15, 30] as const;
export const invoiceRoundingDirections = ["up", "nearest"] as const;
export const peppolVerificationStatuses = ["pending", "verified"] as const;
export const subscriptionStatuses = ["incomplete", "incomplete_expired", "trialing", "active", "past_due", "canceled", "unpaid", "paused"] as const;
export const billingIntervals = ["month", "year"] as const;
export const languages = ["en", "nl", "de", "fr"] as const;

export const workspaces = pgTable(
  "workspaces",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    companyName: text("company_name"),
    street: text("street"),
    postalCode: text("postal_code"),
    city: text("city"),
    country: text("country"),
    vatNumber: text("vat_number"),
    defaultVatRateBasisPoints: integer("default_vat_rate_basis_points").notNull().default(2100),
    taxName: text("tax_name").notNull().default("VAT"),
    legalName: text("legal_name"),
    companyRegistrationNumber: text("company_registration_number"),
    iban: text("iban"),
    bic: text("bic"),
    paymentTermDays: integer("payment_term_days").notNull().default(30),
    fixedPeppolScheme: text("fixed_peppol_scheme"),
    fixedPeppolValue: text("fixed_peppol_value"),
    contactName: text("contact_name"),
    contactPhone: text("contact_phone"),
    contactEmail: text("contact_email"),
    defaultLanguage: text("default_language", { enum: languages }).notNull().default("en"),
    defaultCurrency: text("default_currency").notNull().default("EUR"),
    invoiceEmailAddress: text("invoice_email_address"),
    peppolCompanyId: text("peppol_company_id"),
    peppolVerificationStatus: text("peppol_verification_status", { enum: peppolVerificationStatuses }),
    peppolVerificationUrl: text("peppol_verification_url"),
    invoiceRoundingStepMinutes: integer("invoice_rounding_step_minutes").$type<(typeof invoiceRoundingSteps)[number]>(),
    invoiceRoundingDirection: text("invoice_rounding_direction", { enum: invoiceRoundingDirections })
      .notNull()
      .default("up"),
    freeAccessUntil: timestamp("free_access_until", { withTimezone: true })
      .notNull()
      .default(sql`now() + interval '30 days'`),
    stripeCustomerId: text("stripe_customer_id"),
    subscriptionId: text("subscription_id"),
    subscriptionStatus: text("subscription_status", { enum: subscriptionStatuses }),
    subscriptionInterval: text("subscription_interval", { enum: billingIntervals }),
    subscriptionQuantity: integer("subscription_quantity"),
    subscriptionPeriodEnd: timestamp("subscription_period_end", { withTimezone: true }),
    subscriptionCancelAt: timestamp("subscription_cancel_at", { withTimezone: true }),
    subscriptionPricePerMemberAmount: integer("subscription_price_per_member_amount"),
    subscriptionPricePerMemberCurrency: text("subscription_price_per_member_currency"),
    createdAt: createdAt(),
  },
  (table) => [
    check("workspaces_country_check", sql`${table.country} ~ '^[A-Z]{2}$'`),
    check("workspaces_tax_name_check", sql`btrim(${table.taxName}) <> ''`),
    check("workspaces_iban_check", sql`${table.iban} ~ '^[A-Z]{2}[0-9]{2}[A-Z0-9]{11,30}$'`),
    check("workspaces_payment_term_days_check", sql`${table.paymentTermDays} between 0 and 365`),
    check("workspaces_fixed_peppol_scheme_check", sql`${table.fixedPeppolScheme} ~ '^[0-9]{4}$'`),
    check(
      "workspaces_fixed_peppol_identifier_check",
      sql`(${table.fixedPeppolScheme} is null) = (${table.fixedPeppolValue} is null)`,
    ),
    check(
      "workspaces_peppol_verification_status_check",
      sql`${table.peppolVerificationStatus} in ('pending', 'verified')`,
    ),
    check(
      "workspaces_peppol_connection_check",
      sql`(${table.peppolCompanyId} is null) = (${table.peppolVerificationStatus} is null)`,
    ),
    uniqueIndex("workspaces_peppol_company_id_index").on(table.peppolCompanyId),
    check("workspaces_invoice_rounding_step_minutes_check", sql`${table.invoiceRoundingStepMinutes} in (6, 15, 30)`),
    check(
      "workspaces_invoice_rounding_direction_check",
      sql`${table.invoiceRoundingDirection} in ('up', 'nearest')`,
    ),
    check(
      "workspaces_default_vat_rate_check",
      sql`${table.defaultVatRateBasisPoints} between 0 and 10000`,
    ),
    check("workspaces_default_language_check", sql`${table.defaultLanguage} in ('en', 'nl', 'de', 'fr')`),
    check("workspaces_default_currency_check", sql`${table.defaultCurrency} ~ '^[A-Z]{3}$'`),
    uniqueIndex("workspaces_subscription_id_index").on(table.subscriptionId),
    check(
      "workspaces_subscription_status_check",
      sql`${table.subscriptionStatus} in ('incomplete', 'incomplete_expired', 'trialing', 'active', 'past_due', 'canceled', 'unpaid', 'paused')`,
    ),
    check("workspaces_subscription_interval_check", sql`${table.subscriptionInterval} in ('month', 'year')`),
    check(
      "workspaces_subscription_check",
      sql`(${table.subscriptionId} is null) = (${table.subscriptionStatus} is null) and (${table.subscriptionId} is null) = (${table.subscriptionInterval} is null) and (${table.subscriptionId} is null) = (${table.subscriptionQuantity} is null) and (${table.subscriptionId} is null) = (${table.subscriptionPeriodEnd} is null)`,
    ),
    check(
      "workspaces_subscription_price_check",
      sql`(${table.subscriptionPricePerMemberAmount} is null) = (${table.subscriptionPricePerMemberCurrency} is null)`,
    ),
    check("workspaces_subscription_price_currency_check", sql`${table.subscriptionPricePerMemberCurrency} ~ '^[A-Z]{3}$'`),
  ],
);

export const handledBillingEvents = pgTable("handled_billing_events", {
  eventId: text("event_id").primaryKey(),
  workspaceId: uuid("workspace_id")
    .notNull()
    .references(() => workspaces.id, { onDelete: "cascade" }),
  handledAt: timestamp("handled_at", { withTimezone: true }).notNull().defaultNow(),
});

export const members = pgTable(
  "members",
  {
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    id: uuid("id").notNull().defaultRandom(),
    role: text("role", { enum: roles }).notNull(),
    endedAt: timestamp("ended_at", { withTimezone: true }),
    createdAt: createdAt(),
    lastUsedAt: timestamp("last_used_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    primaryKey({ columns: [table.workspaceId, table.userId] }),
    uniqueIndex("members_workspace_id_id_index").on(table.workspaceId, table.id),
    uniqueIndex("members_one_owner_index").on(table.workspaceId).where(sql`${table.role} = 'owner'`),
    index("members_user_id_index").on(table.userId),
    check("members_role_check", sql`${table.role} in ('owner', 'admin', 'member')`),
    check("members_owner_stays_check", sql`${table.role} <> 'owner' or ${table.endedAt} is null`),
  ],
);

export const memberRates = pgTable(
  "member_rates",
  {
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    id: uuid("id").notNull().defaultRandom(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    startsOn: date("starts_on", { mode: "string" }).notNull(),
    hourlyRateAmount: integer("hourly_rate_amount").notNull(),
    hourlyRateCurrency: text("hourly_rate_currency").notNull(),
    createdAt: createdAt(),
  },
  (table) => [
    primaryKey({ columns: [table.workspaceId, table.id] }),
    unique("member_rates_user_starts_on_unique").on(table.workspaceId, table.userId, table.startsOn),
    check("member_rates_hourly_rate_amount_check", sql`${table.hourlyRateAmount} >= 0`),
    check("member_rates_hourly_rate_currency_check", sql`${table.hourlyRateCurrency} ~ '^[A-Z]{3}$'`),
  ],
);

export const invitableRoles = ["admin", "member"] as const;

export type InvitableRole = (typeof invitableRoles)[number];

export const invitations = pgTable(
  "invitations",
  {
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    id: uuid("id").notNull().defaultRandom(),
    email: text("email").notNull(),
    role: text("role", { enum: invitableRoles }).notNull(),
    tokenHash: text("token_hash").notNull(),
    invitedByUserId: text("invited_by_user_id").notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    acceptedAt: timestamp("accepted_at", { withTimezone: true }),
    acceptedByUserId: text("accepted_by_user_id"),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    createdAt: createdAt(),
  },
  (table) => [
    primaryKey({ columns: [table.workspaceId, table.id] }),
    uniqueIndex("invitations_token_hash_index").on(table.tokenHash),
    index("invitations_workspace_id_email_index").on(table.workspaceId, table.email),
    check("invitations_role_check", sql`${table.role} in ('admin', 'member')`),
    check("invitations_accepted_check", sql`(${table.acceptedAt} is null) = (${table.acceptedByUserId} is null)`),
  ],
);

export const connectedApps = pgTable(
  "connected_apps",
  {
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    id: uuid("id").notNull().defaultRandom(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    clientId: text("client_id")
      .notNull()
      .references(() => oauthClients.clientId, { onDelete: "cascade" }),
    access: text("access", { enum: accessLevels }).notNull(),
    connectedAt: timestamp("connected_at", { withTimezone: true }).notNull().defaultNow(),
    lastUsedAt: timestamp("last_used_at", { withTimezone: true }),
  },
  (table) => [
    primaryKey({ columns: [table.workspaceId, table.id] }),
    uniqueIndex("connected_apps_workspace_id_user_id_client_id_index").on(table.workspaceId, table.userId, table.clientId),
    index("connected_apps_client_id_index").on(table.clientId),
    index("connected_apps_user_id_index").on(table.userId),
    check("connected_apps_access_check", sql`${table.access} in ('full', 'read_only')`),
  ],
);

export const confirmableActions = ["delete_time_entry", "finalise_invoice", "credit_invoice", "send_invoice"] as const;

export type ConfirmableAction = (typeof confirmableActions)[number];

export const confirmations = pgTable(
  "confirmations",
  {
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    id: uuid("id").notNull().defaultRandom(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    codeHash: text("code_hash").notNull(),
    action: text("action", { enum: confirmableActions }).notNull(),
    subjectId: uuid("subject_id").notNull(),
    previewFingerprint: text("preview_fingerprint").notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    usedAt: timestamp("used_at", { withTimezone: true }),
    createdAt: createdAt(),
  },
  (table) => [
    primaryKey({ columns: [table.workspaceId, table.id] }),
    uniqueIndex("confirmations_workspace_id_code_hash_index").on(table.workspaceId, table.codeHash),
    index("confirmations_user_id_index").on(table.userId),
    check(
      "confirmations_action_check",
      sql`${table.action} in ('delete_time_entry', 'finalise_invoice', 'credit_invoice', 'send_invoice')`,
    ),
  ],
);

export const taxTreatments = ["standard", "reverse_charge", "outside_scope", "exempt"] as const;

export const clients = pgTable(
  "clients",
  {
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    id: uuid("id").notNull().defaultRandom(),
    name: text("name").notNull(),
    street: text("street").notNull(),
    postalCode: text("postal_code").notNull(),
    city: text("city").notNull(),
    country: text("country").notNull(),
    vatNumber: text("vat_number"),
    paymentTermDays: integer("payment_term_days"),
    vatValid: boolean("vat_valid"),
    vatCheckedAt: timestamp("vat_checked_at", { withTimezone: true }),
    vatConsultationNumber: text("vat_consultation_number"),
    vatRegisteredName: text("vat_registered_name"),
    vatRegisteredAddress: text("vat_registered_address"),
    fixedTaxTreatment: text("fixed_tax_treatment", { enum: taxTreatments }),
    fixedTaxExemptionReason: text("fixed_tax_exemption_reason"),
    fixedPeppolScheme: text("fixed_peppol_scheme"),
    fixedPeppolValue: text("fixed_peppol_value"),
    buyerReference: text("buyer_reference"),
    language: text("language", { enum: languages }).notNull().default("en"),
    currency: text("currency").notNull().default("EUR"),
    invoiceEmailAddresses: text("invoice_email_addresses").array().notNull().default(sql`'{}'::text[]`),
    attachEInvoice: boolean("attach_e_invoice").notNull().default(false),
    createdAt: createdAt(),
  },
  (table) => [
    primaryKey({ columns: [table.workspaceId, table.id] }),
    check("clients_language_check", sql`${table.language} in ('en', 'nl', 'de', 'fr')`),
    check("clients_currency_check", sql`${table.currency} ~ '^[A-Z]{3}$'`),
    check(
      "clients_fixed_tax_treatment_check",
      sql`${table.fixedTaxTreatment} in ('standard', 'reverse_charge', 'outside_scope', 'exempt')`,
    ),
    check(
      "clients_fixed_tax_exemption_reason_check",
      sql`(${table.fixedTaxTreatment} is not distinct from 'exempt') = (${table.fixedTaxExemptionReason} is not null and btrim(${table.fixedTaxExemptionReason}) <> '')`,
    ),
    check("clients_fixed_peppol_scheme_check", sql`${table.fixedPeppolScheme} ~ '^[0-9]{4}$'`),
    check(
      "clients_fixed_peppol_identifier_check",
      sql`(${table.fixedPeppolScheme} is null) = (${table.fixedPeppolValue} is null)`,
    ),
    check("clients_vat_check_check", sql`(${table.vatValid} is null) = (${table.vatCheckedAt} is null)`),
    check("clients_country_check", sql`${table.country} ~ '^[A-Z]{2}$'`),
    check("clients_payment_term_days_check", sql`${table.paymentTermDays} between 0 and 365`),
    check("clients_name_check", sql`btrim(${table.name}) <> ''`),
  ],
);

export const billingModes = ["project", "person"] as const;

export type BillingMode = (typeof billingModes)[number];

export const projects = pgTable(
  "projects",
  {
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    id: uuid("id").notNull().defaultRandom(),
    clientId: uuid("client_id").notNull(),
    name: text("name").notNull(),
    billingMode: text("billing_mode", { enum: billingModes }).notNull().default("project"),
    createdAt: createdAt(),
  },
  (table) => [
    primaryKey({ columns: [table.workspaceId, table.id] }),
    foreignKey({
      columns: [table.workspaceId, table.clientId],
      foreignColumns: [clients.workspaceId, clients.id],
    }),
    index("projects_workspace_id_client_id_index").on(table.workspaceId, table.clientId),
    check("projects_name_check", sql`btrim(${table.name}) <> ''`),
    check("projects_billing_mode_check", sql`${table.billingMode} in ('project', 'person')`),
  ],
);

export const projectRates = pgTable(
  "project_rates",
  {
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    id: uuid("id").notNull().defaultRandom(),
    projectId: uuid("project_id").notNull(),
    startsOn: date("starts_on", { mode: "string" }).notNull(),
    hourlyRateAmount: integer("hourly_rate_amount").notNull(),
    hourlyRateCurrency: text("hourly_rate_currency").notNull(),
    createdAt: createdAt(),
  },
  (table) => [
    primaryKey({ columns: [table.workspaceId, table.id] }),
    foreignKey({
      columns: [table.workspaceId, table.projectId],
      foreignColumns: [projects.workspaceId, projects.id],
    }),
    unique("project_rates_project_starts_on_unique").on(table.workspaceId, table.projectId, table.startsOn),
    check("project_rates_hourly_rate_amount_check", sql`${table.hourlyRateAmount} >= 0`),
    check("project_rates_hourly_rate_currency_check", sql`${table.hourlyRateCurrency} ~ '^[A-Z]{3}$'`),
  ],
);

export const tasks = pgTable(
  "tasks",
  {
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    id: uuid("id").notNull().defaultRandom(),
    name: text("name").notNull(),
    billable: boolean("billable").notNull(),
    archived: boolean("archived").notNull().default(false),
    createdAt: createdAt(),
  },
  (table) => [
    primaryKey({ columns: [table.workspaceId, table.id] }),
    check("tasks_name_check", sql`btrim(${table.name}) <> ''`),
  ],
);

export const projectTasks = pgTable(
  "project_tasks",
  {
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    projectId: uuid("project_id").notNull(),
    taskId: uuid("task_id").notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.workspaceId, table.projectId, table.taskId] }),
    foreignKey({
      name: "project_tasks_project_fk",
      columns: [table.workspaceId, table.projectId],
      foreignColumns: [projects.workspaceId, projects.id],
    }),
    foreignKey({
      name: "project_tasks_task_fk",
      columns: [table.workspaceId, table.taskId],
      foreignColumns: [tasks.workspaceId, tasks.id],
    }),
    index("project_tasks_workspace_id_task_id_index").on(table.workspaceId, table.taskId),
  ],
);

export const taskRates = pgTable(
  "task_rates",
  {
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    id: uuid("id").notNull().defaultRandom(),
    projectId: uuid("project_id").notNull(),
    taskId: uuid("task_id").notNull(),
    startsOn: date("starts_on", { mode: "string" }).notNull(),
    hourlyRateAmount: integer("hourly_rate_amount").notNull(),
    hourlyRateCurrency: text("hourly_rate_currency").notNull(),
    createdAt: createdAt(),
  },
  (table) => [
    primaryKey({ columns: [table.workspaceId, table.id] }),
    foreignKey({
      name: "task_rates_project_fk",
      columns: [table.workspaceId, table.projectId],
      foreignColumns: [projects.workspaceId, projects.id],
    }),
    foreignKey({
      name: "task_rates_task_fk",
      columns: [table.workspaceId, table.taskId],
      foreignColumns: [tasks.workspaceId, tasks.id],
    }),
    unique("task_rates_project_task_starts_on_unique").on(
      table.workspaceId,
      table.projectId,
      table.taskId,
      table.startsOn,
    ),
    index("task_rates_workspace_id_task_id_index").on(table.workspaceId, table.taskId),
    check("task_rates_hourly_rate_amount_check", sql`${table.hourlyRateAmount} >= 0`),
    check("task_rates_hourly_rate_currency_check", sql`${table.hourlyRateCurrency} ~ '^[A-Z]{3}$'`),
  ],
);

export const projectMemberRates = pgTable(
  "project_member_rates",
  {
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    id: uuid("id").notNull().defaultRandom(),
    projectId: uuid("project_id").notNull(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    startsOn: date("starts_on", { mode: "string" }).notNull(),
    hourlyRateAmount: integer("hourly_rate_amount").notNull(),
    hourlyRateCurrency: text("hourly_rate_currency").notNull(),
    createdAt: createdAt(),
  },
  (table) => [
    primaryKey({ columns: [table.workspaceId, table.id] }),
    foreignKey({
      name: "project_member_rates_project_fk",
      columns: [table.workspaceId, table.projectId],
      foreignColumns: [projects.workspaceId, projects.id],
    }),
    unique("project_member_rates_project_user_starts_on_unique").on(
      table.workspaceId,
      table.projectId,
      table.userId,
      table.startsOn,
    ),
    check("project_member_rates_hourly_rate_amount_check", sql`${table.hourlyRateAmount} >= 0`),
    check("project_member_rates_hourly_rate_currency_check", sql`${table.hourlyRateCurrency} ~ '^[A-Z]{3}$'`),
  ],
);

const bytes = customType<{ data: Uint8Array<ArrayBuffer>; driverData: Buffer }>({
  dataType: () => "bytea",
  toDriver: (value) => Buffer.from(value),
  fromDriver: (value) => new Uint8Array(value),
});

export const invoiceStatuses = ["draft", "finalised", "credit_note"] as const;

export const taxCategories = ["S", "Z", "E", "AE", "O"] as const;

export const exchangeRateSources = ["ecb", "manual"] as const;

export const invoices = pgTable(
  "invoices",
  {
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    id: uuid("id").notNull().defaultRandom(),
    clientId: uuid("client_id").notNull(),
    clientName: text("client_name").notNull(),
    status: text("status", { enum: invoiceStatuses }).notNull(),
    number: text("number"),
    periodStart: date("period_start", { mode: "string" }).notNull(),
    periodEnd: date("period_end", { mode: "string" }).notNull(),
    invoiceDate: date("invoice_date", { mode: "string" }),
    dueDate: date("due_date", { mode: "string" }),
    includesTimeSpecification: boolean("includes_time_specification").notNull().default(true),
    includesPeople: boolean("includes_people").notNull().default(false),
    taxTreatment: text("tax_treatment", { enum: taxTreatments }).notNull(),
    taxExemptionReason: text("tax_exemption_reason"),
    creditedInvoiceId: uuid("credited_invoice_id"),
    taxName: text("tax_name"),
    language: text("language", { enum: languages }).notNull().default("en"),
    currency: text("currency").notNull().default("EUR"),
    nationalVatAmount: integer("national_vat_amount"),
    nationalVatCurrency: text("national_vat_currency"),
    exchangeRateSource: text("exchange_rate_source", { enum: exchangeRateSources }),
    exchangeRateDate: date("exchange_rate_date", { mode: "string" }),
    exchangeRateFromPerEuro: numeric("exchange_rate_from_per_euro"),
    exchangeRateToPerEuro: numeric("exchange_rate_to_per_euro"),
    createdAt: createdAt(),
  },
  (table) => [
    primaryKey({ columns: [table.workspaceId, table.id] }),
    check("invoices_exchange_rate_source_check", sql`${table.exchangeRateSource} in ('ecb', 'manual')`),
    check(
      "invoices_national_vat_check",
      sql`(${table.nationalVatAmount} is null) = (${table.nationalVatCurrency} is null) and (${table.nationalVatAmount} is null) = (${table.exchangeRateSource} is null) and (${table.nationalVatAmount} is null) = (${table.exchangeRateDate} is null) and (${table.nationalVatAmount} is null) = (${table.exchangeRateFromPerEuro} is null) and (${table.nationalVatAmount} is null) = (${table.exchangeRateToPerEuro} is null) and (${table.nationalVatAmount} is null or ${table.status} <> 'draft')`,
    ),
    check("invoices_language_check", sql`${table.language} in ('en', 'nl', 'de', 'fr')`),
    check("invoices_currency_check", sql`${table.currency} ~ '^[A-Z]{3}$'`),
    foreignKey({
      columns: [table.workspaceId, table.clientId],
      foreignColumns: [clients.workspaceId, clients.id],
    }),
    index("invoices_workspace_id_client_id_index").on(table.workspaceId, table.clientId),
    unique("invoices_number_unique").on(table.workspaceId, table.number),
    foreignKey({
      name: "invoices_credited_invoice_fk",
      columns: [table.workspaceId, table.creditedInvoiceId],
      foreignColumns: [table.workspaceId, table.id],
    }),
    unique("invoices_credited_once_unique").on(table.workspaceId, table.creditedInvoiceId),
    check("invoices_status_check", sql`${table.status} in ('draft', 'finalised', 'credit_note')`),
    check(
      "invoices_finalised_check",
      sql`(${table.status} = 'draft') = (${table.number} is null) and (${table.status} = 'draft' or (${table.invoiceDate} is not null and ${table.dueDate} is not null))`,
    ),
    check("invoices_tax_name_check", sql`${table.status} = 'draft' or ${table.taxName} is not null`),
    check("invoices_period_check", sql`${table.periodEnd} >= ${table.periodStart}`),
    check(
      "invoices_credit_note_check",
      sql`(${table.status} = 'credit_note') = (${table.creditedInvoiceId} is not null)`,
    ),
    check(
      "invoices_tax_treatment_check",
      sql`${table.taxTreatment} in ('standard', 'reverse_charge', 'outside_scope', 'exempt')`,
    ),
    check(
      "invoices_tax_exemption_reason_check",
      sql`(${table.taxTreatment} = 'exempt') = (${table.taxExemptionReason} is not null and btrim(${table.taxExemptionReason}) <> '')`,
    ),
  ],
);

export const invoiceLineKinds = ["time", "manual"] as const;

export const invoiceLines = pgTable(
  "invoice_lines",
  {
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    id: uuid("id").notNull().defaultRandom(),
    invoiceId: uuid("invoice_id").notNull(),
    position: integer("position").notNull(),
    kind: text("kind", { enum: invoiceLineKinds }).notNull(),
    description: text("description").notNull(),
    projectId: uuid("project_id"),
    projectName: text("project_name"),
    taskId: uuid("task_id"),
    taskName: text("task_name"),
    minutes: integer("minutes"),
    quantityThousandths: integer("quantity_thousandths"),
    rateAmount: integer("rate_amount").notNull(),
    rateCurrency: text("rate_currency").notNull(),
    amount: integer("amount").notNull(),
    vatRateBasisPoints: integer("vat_rate_basis_points").notNull(),
    taxCategory: text("tax_category", { enum: taxCategories }).notNull(),
    originalMinutes: integer("original_minutes"),
    originalRateAmount: integer("original_rate_amount"),
  },
  (table) => [
    primaryKey({ columns: [table.workspaceId, table.id] }),
    foreignKey({
      columns: [table.workspaceId, table.invoiceId],
      foreignColumns: [invoices.workspaceId, invoices.id],
    }),
    foreignKey({
      columns: [table.workspaceId, table.projectId],
      foreignColumns: [projects.workspaceId, projects.id],
    }),
    foreignKey({
      name: "invoice_lines_task_fk",
      columns: [table.workspaceId, table.taskId],
      foreignColumns: [tasks.workspaceId, tasks.id],
    }),
    check("invoice_lines_task_check", sql`(${table.taskId} is null) = (${table.taskName} is null)`),
    unique("invoice_lines_invoice_position_unique").on(table.workspaceId, table.invoiceId, table.position),
    check("invoice_lines_rate_amount_check", sql`${table.kind} = 'manual' or ${table.rateAmount} >= 0`),
    check("invoice_lines_kind_check", sql`${table.kind} in ('time', 'manual')`),
    check(
      "invoice_lines_time_check",
      sql`(${table.kind} = 'time') = (${table.projectId} is not null and ${table.projectName} is not null and ${table.minutes} is not null)`,
    ),
    check(
      "invoice_lines_manual_check",
      sql`(${table.kind} = 'manual') = (${table.quantityThousandths} is not null) and (${table.kind} = 'time' or (${table.taskId} is null and ${table.originalMinutes} is null))`,
    ),
    check("invoice_lines_rate_currency_check", sql`${table.rateCurrency} ~ '^[A-Z]{3}$'`),
    check("invoice_lines_vat_rate_check", sql`${table.vatRateBasisPoints} between 0 and 10000`),
    check("invoice_lines_tax_category_check", sql`${table.taxCategory} in ('S', 'Z', 'E', 'AE', 'O')`),
    check(
      "invoice_lines_tax_category_rate_check",
      sql`(${table.taxCategory} = 'S') = (${table.vatRateBasisPoints} > 0)`,
    ),
    check("invoice_lines_description_check", sql`btrim(${table.description}) <> ''`),
    check(
      "invoice_lines_original_check",
      sql`(${table.originalMinutes} is null) = (${table.originalRateAmount} is null)`,
    ),
  ],
);

export const creditedTimeEntries = pgTable(
  "credited_time_entries",
  {
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    invoiceLineId: uuid("invoice_line_id").notNull(),
    timeEntryId: uuid("time_entry_id").notNull(),
    userId: text("user_id"),
    date: date("date", { mode: "string" }).notNull(),
    durationMinutes: integer("duration_minutes").notNull(),
    note: text("note"),
    invoicedMinutes: integer("invoiced_minutes").notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.workspaceId, table.invoiceLineId, table.timeEntryId] }),
    foreignKey({
      columns: [table.workspaceId, table.invoiceLineId],
      foreignColumns: [invoiceLines.workspaceId, invoiceLines.id],
    }),
    foreignKey({
      columns: [table.workspaceId, table.userId],
      foreignColumns: [members.workspaceId, members.userId],
    }),
  ],
);

export const invoiceNumberSeries = pgTable(
  "invoice_number_series",
  {
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    key: text("key").notNull(),
    nextNumber: integer("next_number").notNull(),
    lastUsedNumber: integer("last_used_number").notNull().default(0),
  },
  (table) => [
    primaryKey({ columns: [table.workspaceId, table.key] }),
    check("invoice_number_series_next_number_check", sql`${table.nextNumber} > ${table.lastUsedNumber}`),
    check("invoice_number_series_last_used_number_check", sql`${table.lastUsedNumber} >= 0`),
  ],
);

export const invoiceNumbering = pgTable(
  "invoice_numbering",
  {
    workspaceId: uuid("workspace_id")
      .primaryKey()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    prefix: text("prefix"),
  },
  (table) => [
    check(
      "invoice_numbering_prefix_check",
      sql`${table.prefix} ~ '^[A-Za-z0-9./_-]{0,19}[A-Za-z./_-]$' and ${table.prefix} ~ '[A-Za-z]'`,
    ),
  ],
);

export const invoicePdfs = pgTable(
  "invoice_pdfs",
  {
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    invoiceId: uuid("invoice_id").notNull(),
    content: bytes("content").notNull(),
    sha256: text("sha256").notNull(),
    createdAt: createdAt(),
  },
  (table) => [
    primaryKey({ columns: [table.workspaceId, table.invoiceId] }),
    foreignKey({
      columns: [table.workspaceId, table.invoiceId],
      foreignColumns: [invoices.workspaceId, invoices.id],
    }),
    check("invoice_pdfs_sha256_check", sql`${table.sha256} ~ '^[0-9a-f]{64}$'`),
  ],
);

export const eInvoiceFormats = ["peppol-bis-3", "xrechnung-3"] as const;

export const invoiceXmls = pgTable(
  "invoice_xmls",
  {
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    invoiceId: uuid("invoice_id").notNull(),
    content: bytes("content").notNull(),
    sha256: text("sha256").notNull(),
    format: text("format", { enum: eInvoiceFormats }).notNull(),
    rulesVersion: text("rules_version").notNull(),
    createdAt: createdAt(),
  },
  (table) => [
    primaryKey({ columns: [table.workspaceId, table.invoiceId] }),
    foreignKey({
      columns: [table.workspaceId, table.invoiceId],
      foreignColumns: [invoices.workspaceId, invoices.id],
    }),
    check("invoice_xmls_sha256_check", sql`${table.sha256} ~ '^[0-9a-f]{64}$'`),
    check("invoice_xmls_format_check", sql`${table.format} in ('peppol-bis-3', 'xrechnung-3')`),
    check("invoice_xmls_rules_version_check", sql`btrim(${table.rulesVersion}) <> ''`),
  ],
);

export const peppolSendStatuses = ["not_on_peppol", "sending", "delivered", "failed"] as const;

export const peppolSends = pgTable(
  "peppol_sends",
  {
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    id: uuid("id").notNull().defaultRandom(),
    invoiceId: uuid("invoice_id").notNull(),
    attemptId: uuid("attempt_id").notNull(),
    occurredAt: timestamp("occurred_at", { withTimezone: true })
      .notNull()
      .default(sql`clock_timestamp()`),
    status: text("status", { enum: peppolSendStatuses }).notNull(),
    recipientScheme: text("recipient_scheme").notNull(),
    recipientValue: text("recipient_value").notNull(),
    documentId: text("document_id"),
    reason: text("reason"),
  },
  (table) => [
    primaryKey({ columns: [table.workspaceId, table.id] }),
    foreignKey({
      columns: [table.workspaceId, table.invoiceId],
      foreignColumns: [invoices.workspaceId, invoices.id],
    }),
    index("peppol_sends_workspace_id_invoice_id_index").on(table.workspaceId, table.invoiceId),
    index("peppol_sends_workspace_id_document_id_index").on(table.workspaceId, table.documentId),
    check("peppol_sends_status_check", sql`${table.status} in ('not_on_peppol', 'sending', 'delivered', 'failed')`),
    check(
      "peppol_sends_document_id_check",
      sql`case ${table.status} when 'not_on_peppol' then ${table.documentId} is null when 'failed' then true else ${table.documentId} is not null end`,
    ),
    check("peppol_sends_reason_check", sql`(${table.reason} is not null) = (${table.status} in ('not_on_peppol', 'failed'))`),
  ],
);

export const invoiceSendMethods = ["email", "manual"] as const;

export const invoiceSends = pgTable(
  "invoice_sends",
  {
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    id: uuid("id").notNull().defaultRandom(),
    invoiceId: uuid("invoice_id").notNull(),
    occurredAt: timestamp("occurred_at", { withTimezone: true })
      .notNull()
      .default(sql`clock_timestamp()`),
    method: text("method", { enum: invoiceSendMethods }).notNull(),
    recipients: text("recipients").array().notNull().default(sql`'{}'::text[]`),
  },
  (table) => [
    primaryKey({ columns: [table.workspaceId, table.id] }),
    foreignKey({
      columns: [table.workspaceId, table.invoiceId],
      foreignColumns: [invoices.workspaceId, invoices.id],
    }),
    index("invoice_sends_workspace_id_invoice_id_index").on(table.workspaceId, table.invoiceId),
    check("invoice_sends_method_check", sql`${table.method} in ('email', 'manual')`),
  ],
);

export const invoicePayments = pgTable(
  "invoice_payments",
  {
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    invoiceId: uuid("invoice_id").notNull(),
    paidOn: date("paid_on", { mode: "string" }).notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.workspaceId, table.invoiceId] }),
    foreignKey({
      columns: [table.workspaceId, table.invoiceId],
      foreignColumns: [invoices.workspaceId, invoices.id],
    }),
  ],
);

export const timeEntrySources = ["web", "api", "mcp", "import", "calendar", "activity", "agent"] as const;

export type TimeEntrySource = (typeof timeEntrySources)[number];

export const timeEntries = pgTable(
  "time_entries",
  {
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    id: uuid("id").notNull().defaultRandom(),
    userId: text("user_id").notNull(),
    projectId: uuid("project_id").notNull(),
    taskId: uuid("task_id"),
    date: date("date", { mode: "string" }).notNull(),
    durationMinutes: integer("duration_minutes"),
    minutesBeforeRun: integer("minutes_before_run").notNull().default(0),
    note: text("note"),
    startsAt: timestamp("starts_at", { withTimezone: true }),
    endsAt: timestamp("ends_at", { withTimezone: true }),
    hourlyRateAmount: integer("hourly_rate_amount").notNull(),
    hourlyRateCurrency: text("hourly_rate_currency").notNull(),
    invoiceLineId: uuid("invoice_line_id"),
    invoicedMinutes: integer("invoiced_minutes"),
    source: text("source", { enum: timeEntrySources }).notNull().default("web"),
    sourceApp: text("source_app"),
    invoicedElsewhereIn: text("invoiced_elsewhere_in"),
    invoicedElsewhereNumber: text("invoiced_elsewhere_number"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [
    primaryKey({ columns: [table.workspaceId, table.id] }),
    foreignKey({
      columns: [table.workspaceId, table.userId],
      foreignColumns: [members.workspaceId, members.userId],
    }),
    foreignKey({
      columns: [table.workspaceId, table.projectId],
      foreignColumns: [projects.workspaceId, projects.id],
    }),
    foreignKey({
      columns: [table.workspaceId, table.invoiceLineId],
      foreignColumns: [invoiceLines.workspaceId, invoiceLines.id],
    }),
    foreignKey({
      name: "time_entries_task_fk",
      columns: [table.workspaceId, table.taskId],
      foreignColumns: [tasks.workspaceId, tasks.id],
    }),
    index("time_entries_workspace_id_invoice_line_id_index").on(table.workspaceId, table.invoiceLineId),
    index("time_entries_workspace_id_user_id_date_index").on(table.workspaceId, table.userId, table.date),
    index("time_entries_workspace_id_project_id_index").on(table.workspaceId, table.projectId),
    index("time_entries_workspace_id_task_id_index").on(table.workspaceId, table.taskId),
    uniqueIndex("time_entries_one_running_per_member_index")
      .on(table.workspaceId, table.userId)
      .where(sql`${table.durationMinutes} is null`),
    check("time_entries_duration_minutes_check", sql`${table.durationMinutes} between 1 and 1440`),
    check("time_entries_minutes_before_run_check", sql`${table.minutesBeforeRun} between 0 and 1440`),
    check(
      "time_entries_minutes_before_run_only_while_running_check",
      sql`${table.minutesBeforeRun} = 0 or ${table.durationMinutes} is null`,
    ),
    check("time_entries_invoiced_minutes_check", sql`${table.invoicedMinutes} between 0 and 1440`),
    check(
      "time_entries_invoiced_minutes_only_on_an_invoice_check",
      sql`(${table.invoicedMinutes} is null) = (${table.invoiceLineId} is null)`,
    ),
    check("time_entries_ends_after_start_check", sql`${table.endsAt} > ${table.startsAt}`),
    check(
      "time_entries_running_check",
      sql`${table.durationMinutes} is not null or (${table.startsAt} is not null and ${table.endsAt} is null)`,
    ),
    check("time_entries_hourly_rate_amount_check", sql`${table.hourlyRateAmount} >= 0`),
    check("time_entries_hourly_rate_currency_check", sql`${table.hourlyRateCurrency} ~ '^[A-Z]{3}$'`),
    check("time_entries_source_check", sql`${table.source} in ('web', 'api', 'mcp', 'import', 'calendar', 'activity', 'agent')`),
    check(
      "time_entries_source_app_only_for_mcp_and_import_check",
      sql`(${table.sourceApp} is not null) = (${table.source} in ('mcp', 'import'))`,
    ),
    check(
      "time_entries_invoiced_in_one_place_check",
      sql`${table.invoiceLineId} is null or ${table.invoicedElsewhereIn} is null`,
    ),
    check(
      "time_entries_invoiced_elsewhere_number_check",
      sql`${table.invoicedElsewhereNumber} is null or ${table.invoicedElsewhereIn} is not null`,
    ),
  ],
);

export const auditActions = [
  "time_entry.added",
  "time_entry.changed",
  "time_entry.deleted",
  "time_entry.timer_started",
  "time_entry.timer_stopped",
  "time_entry.timer_resumed",
  "invoice.draft_created",
  "invoice.draft_deleted",
  "invoice.draft_changed",
  "invoice.line_added",
  "invoice.line_changed",
  "invoice.line_deleted",
  "invoice.lines_reordered",
  "invoice.time_entry_taken_off",
  "invoice.finalised",
  "invoice.credited",
  "invoice.credit_note_created",
  "invoice.tax_treatment_changed",
  "invoice.language_changed",
  "task.added",
  "task.changed",
  "task.archived",
  "task.unarchived",
  "task.deleted",
  "project.tasks_changed",
  "project.rate_added",
  "project.task_rate_added",
  "workspace.settings_changed",
  "workspace.invoice_rounding_changed",
  "workspace.invoice_numbering_changed",
  "client.added",
  "client.changed",
  "client.vat_checked",
  "client.deleted",
  "workspace.peppol_connected",
  "workspace.peppol_verification_changed",
  "invoice.peppol_send_attempted",
  "invoice.peppol_delivery_changed",
  "invoice.currency_changed",
  "invoice.marked_as_sent",
  "invoice.marked_as_paid",
  "invoice.payment_cleared",
  "invoice.emailed",
  "workspace.app_connected",
  "workspace.app_revoked",
  "project.added",
  "project.deleted",
  "import.confirmed",
  "import.undone",
  "workspace.member_invited",
  "workspace.invitation_accepted",
  "workspace.invitation_revoked",
  "member.rate_added",
  "project.billing_mode_changed",
  "project.member_rate_added",
  "workspace.member_removed",
  "workspace.member_left",
  "workspace.role_changed",
  "workspace.ownership_transferred",
  "workspace.subscription_changed",
] as const;

export type AuditAction = (typeof auditActions)[number];

export const auditRecords = pgTable(
  "audit_records",
  {
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    id: uuid("id").notNull().defaultRandom(),
    actorUserId: text("actor_user_id").notNull(),
    actorApp: text("actor_app"),
    occurredAt: timestamp("occurred_at", { withTimezone: true }).notNull().defaultNow(),
    action: text("action", { enum: auditActions }).notNull(),
    subjectId: uuid("subject_id").notNull(),
    before: jsonb("before"),
    after: jsonb("after"),
  },
  (table) => [
    primaryKey({ columns: [table.workspaceId, table.id] }),
    index("audit_records_workspace_id_subject_id_index").on(table.workspaceId, table.subjectId),
    check(
      "audit_records_action_check",
      sql`${table.action} in ('time_entry.added', 'time_entry.changed', 'time_entry.deleted', 'time_entry.timer_started', 'time_entry.timer_stopped', 'time_entry.timer_resumed', 'invoice.draft_created', 'invoice.draft_deleted', 'invoice.draft_changed', 'invoice.line_added', 'invoice.line_changed', 'invoice.line_deleted', 'invoice.lines_reordered', 'invoice.time_entry_taken_off', 'invoice.finalised', 'invoice.credited', 'invoice.credit_note_created', 'invoice.tax_treatment_changed', 'invoice.language_changed', 'task.added', 'task.changed', 'task.archived', 'task.unarchived', 'task.deleted', 'project.tasks_changed', 'project.rate_added', 'project.task_rate_added', 'workspace.settings_changed', 'workspace.invoice_rounding_changed', 'workspace.invoice_numbering_changed', 'client.added', 'client.changed', 'client.vat_checked', 'client.deleted', 'workspace.peppol_connected', 'workspace.peppol_verification_changed', 'invoice.peppol_send_attempted', 'invoice.peppol_delivery_changed', 'invoice.currency_changed', 'invoice.marked_as_sent', 'invoice.marked_as_paid', 'invoice.payment_cleared', 'invoice.emailed', 'workspace.app_connected', 'workspace.app_revoked', 'project.added', 'project.deleted', 'import.confirmed', 'import.undone', 'workspace.member_invited', 'workspace.invitation_accepted', 'workspace.invitation_revoked', 'member.rate_added', 'project.billing_mode_changed', 'project.member_rate_added', 'workspace.member_removed', 'workspace.member_left', 'workspace.role_changed', 'workspace.ownership_transferred', 'workspace.subscription_changed')`,
    ),
  ],
);

export const calendarProviders = ["google", "microsoft"] as const;

export type CalendarProvider = (typeof calendarProviders)[number];

export const eventCalendars = [...calendarProviders, "link"] as const;

export type EventCalendar = (typeof eventCalendars)[number];

export const calendarDecisionKinds = ["approved", "ignored"] as const;

export type CalendarDecisionKind = (typeof calendarDecisionKinds)[number];

export const calendarDecisions = pgTable(
  "calendar_decisions",
  {
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    calendar: text("calendar", { enum: eventCalendars }).notNull(),
    eventId: text("event_id").notNull(),
    decision: text("decision", { enum: calendarDecisionKinds }).notNull(),
    createdAt: createdAt(),
  },
  (table) => [
    primaryKey({ columns: [table.userId, table.calendar, table.eventId] }),
    check("calendar_decisions_calendar_check", sql`${table.calendar} in ('google', 'microsoft', 'link')`),
    check("calendar_decisions_decision_check", sql`${table.decision} in ('approved', 'ignored')`),
  ],
);

export const calendarLinks = pgTable(
  "calendar_links",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    address: text("address").notNull(),
    name: text("name").notNull(),
    createdAt: createdAt(),
    stoppedWorkingAt: timestamp("stopped_working_at", { withTimezone: true }),
  },
  (table) => [unique("calendar_links_user_id_address_unique").on(table.userId, table.address)],
);

export const calendarChoiceKinds = ["series", "title"] as const;

export type CalendarChoiceKind = (typeof calendarChoiceKinds)[number];

export const calendarChoices = pgTable(
  "calendar_choices",
  {
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    kind: text("kind", { enum: calendarChoiceKinds }).notNull(),
    key: text("key").notNull(),
    projectId: uuid("project_id").notNull(),
    taskId: uuid("task_id"),
    chosenAt: timestamp("chosen_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    primaryKey({ columns: [table.workspaceId, table.userId, table.kind, table.key] }),
    foreignKey({
      name: "calendar_choices_project_fk",
      columns: [table.workspaceId, table.projectId],
      foreignColumns: [projects.workspaceId, projects.id],
    }).onDelete("cascade"),
    foreignKey({
      name: "calendar_choices_task_fk",
      columns: [table.workspaceId, table.taskId],
      foreignColumns: [tasks.workspaceId, tasks.id],
    }),
    check("calendar_choices_kind_check", sql`${table.kind} in ('series', 'title')`),
  ],
);

export const handledMoments = pgTable(
  "handled_moments",
  {
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    momentKey: text("moment_key").notNull(),
    createdAt: createdAt(),
  },
  (table) => [primaryKey({ columns: [table.userId, table.momentKey] })],
);

export const ignoredGaps = pgTable(
  "ignored_gaps",
  {
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    startsAt: timestamp("starts_at", { withTimezone: true }).notNull(),
    endsAt: timestamp("ends_at", { withTimezone: true }).notNull(),
    createdAt: createdAt(),
  },
  (table) => [primaryKey({ columns: [table.userId, table.startsAt, table.endsAt] })],
);

export const activityPlaceKinds = ["repository", "linear_project", "linear_team", "folder"] as const;

export type ActivityPlaceKind = (typeof activityPlaceKinds)[number];

export const activityChoices = pgTable(
  "activity_choices",
  {
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    placeKind: text("place_kind", { enum: activityPlaceKinds }).notNull(),
    placeId: text("place_id").notNull(),
    placeName: text("place_name").notNull(),
    projectId: uuid("project_id"),
    taskId: uuid("task_id"),
    chosenAt: timestamp("chosen_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    primaryKey({ columns: [table.workspaceId, table.userId, table.placeKind, table.placeId] }),
    foreignKey({
      name: "activity_choices_project_fk",
      columns: [table.workspaceId, table.projectId],
      foreignColumns: [projects.workspaceId, projects.id],
    }).onDelete("cascade"),
    foreignKey({
      name: "activity_choices_task_fk",
      columns: [table.workspaceId, table.taskId],
      foreignColumns: [tasks.workspaceId, tasks.id],
    }),
    check("activity_choices_place_kind_check", sql`${table.placeKind} in ('repository', 'linear_project', 'linear_team', 'folder')`),
    check("activity_choices_task_needs_project_check", sql`${table.taskId} is null or ${table.projectId} is not null`),
  ],
);

export const machines = pgTable(
  "machines",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    typesPrompts: boolean("types_prompts").notNull(),
    tokenHash: text("token_hash"),
    createdAt: createdAt(),
    lastReportedAt: timestamp("last_reported_at", { withTimezone: true }),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
  },
  (table) => [
    unique("machines_user_id_id_unique").on(table.userId, table.id),
    uniqueIndex("machines_token_hash_index").on(table.tokenHash),
    check("machines_revoked_check", sql`(${table.tokenHash} is null) = (${table.revokedAt} is not null)`),
  ],
);

export const agentEventKinds = ["session_start", "prompt", "stop", "sign_of_life", "session_end"] as const;

export type AgentEventKind = (typeof agentEventKinds)[number];

export const agentPlaceKinds = ["repository", "folder"] as const;

export type AgentPlaceKind = (typeof agentPlaceKinds)[number];

export const agentEvents = pgTable(
  "agent_events",
  {
    userId: text("user_id").notNull(),
    machineId: uuid("machine_id").notNull(),
    agent: text("agent").notNull(),
    sessionId: text("session_id").notNull(),
    kind: text("kind", { enum: agentEventKinds }).notNull(),
    reportedAt: timestamp("reported_at", { withTimezone: true }).notNull(),
    occurredAt: timestamp("occurred_at", { withTimezone: true }).notNull(),
    placeKind: text("place_kind", { enum: agentPlaceKinds }).notNull(),
    placeId: text("place_id").notNull(),
    placeName: text("place_name").notNull(),
    branch: text("branch"),
  },
  (table) => [
    primaryKey({ name: "agent_events_pk", columns: [table.userId, table.machineId, table.agent, table.sessionId, table.kind, table.reportedAt] }),
    foreignKey({
      name: "agent_events_machine_fk",
      columns: [table.userId, table.machineId],
      foreignColumns: [machines.userId, machines.id],
    }).onDelete("cascade"),
    index("agent_events_user_id_occurred_at_index").on(table.userId, table.occurredAt),
    check("agent_events_kind_check", sql`${table.kind} in ('session_start', 'prompt', 'stop', 'sign_of_life', 'session_end')`),
    check("agent_events_place_kind_check", sql`${table.placeKind} in ('repository', 'folder')`),
  ],
);

export const agentSessionBookings = pgTable(
  "agent_session_bookings",
  {
    userId: text("user_id").notNull(),
    machineId: uuid("machine_id").notNull(),
    agent: text("agent").notNull(),
    sessionId: text("session_id").notNull(),
    date: date("date", { mode: "string" }).notNull(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    timeEntryId: uuid("time_entry_id").notNull(),
    createdAt: createdAt(),
  },
  (table) => [
    primaryKey({ name: "agent_session_bookings_pk", columns: [table.userId, table.machineId, table.agent, table.sessionId, table.date] }),
    foreignKey({
      name: "agent_session_bookings_machine_fk",
      columns: [table.userId, table.machineId],
      foreignColumns: [machines.userId, machines.id],
    }).onDelete("cascade"),
    foreignKey({
      name: "agent_session_bookings_time_entry_fk",
      columns: [table.workspaceId, table.timeEntryId],
      foreignColumns: [timeEntries.workspaceId, timeEntries.id],
    }).onDelete("cascade"),
    uniqueIndex("agent_session_bookings_time_entry_index").on(table.workspaceId, table.timeEntryId),
  ],
);

export const referenceRates = pgTable(
  "reference_rates",
  {
    currency: text("currency").notNull(),
    publishedOn: date("published_on").notNull(),
    perEuro: numeric("per_euro").notNull(),
    createdAt: createdAt(),
  },
  (table) => [
    primaryKey({ columns: [table.currency, table.publishedOn] }),
    check("reference_rates_currency_check", sql`${table.currency} ~ '^[A-Z]{3}$'`),
    check("reference_rates_per_euro_check", sql`${table.perEuro} > 0`),
  ],
);

export const referenceRateFetches = pgTable(
  "reference_rate_fetches",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    firstDay: date("first_day").notNull(),
    lastDay: date("last_day").notNull(),
    createdAt: createdAt(),
  },
  (table) => [check("reference_rate_fetches_days_check", sql`${table.firstDay} <= ${table.lastDay}`)],
);

export const importSources = ["harvest", "csv"] as const;

export type ImportSource = (typeof importSources)[number];

export const imports = pgTable(
  "imports",
  {
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    id: uuid("id").notNull().defaultRandom(),
    userId: text("user_id").notNull(),
    source: text("source", { enum: importSources }).notNull(),
    tool: text("tool").notNull(),
    stagedData: jsonb("staged_data"),
    stagedAt: timestamp("staged_at", { withTimezone: true }).notNull().defaultNow(),
    confirmedAt: timestamp("confirmed_at", { withTimezone: true }),
    counts: jsonb("counts"),
  },
  (table) => [
    primaryKey({ columns: [table.workspaceId, table.id] }),
    foreignKey({
      columns: [table.workspaceId, table.userId],
      foreignColumns: [members.workspaceId, members.userId],
    }).onDelete("cascade"),
    check("imports_source_check", sql`${table.source} in ('harvest', 'csv')`),
    check(
      "imports_staged_or_confirmed_check",
      sql`(${table.stagedData} is null) = (${table.confirmedAt} is not null) and (${table.counts} is null) = (${table.confirmedAt} is null)`,
    ),
  ],
);

export const importedRecordKinds = ["client", "project", "task", "time_entry"] as const;

export type ImportedRecordKind = (typeof importedRecordKinds)[number];

export const importedRecords = pgTable(
  "imported_records",
  {
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    importId: uuid("import_id").notNull(),
    kind: text("kind", { enum: importedRecordKinds }).notNull(),
    recordId: uuid("record_id").notNull(),
    source: text("source", { enum: importSources }).notNull(),
    sourceId: text("source_id").notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.workspaceId, table.kind, table.recordId] }),
    foreignKey({
      columns: [table.workspaceId, table.importId],
      foreignColumns: [imports.workspaceId, imports.id],
    }).onDelete("cascade"),
    uniqueIndex("imported_records_source_id_index").on(table.workspaceId, table.source, table.kind, table.sourceId),
    index("imported_records_workspace_id_import_id_index").on(table.workspaceId, table.importId),
    check("imported_records_kind_check", sql`${table.kind} in ('client', 'project', 'task', 'time_entry')`),
    check("imported_records_source_check", sql`${table.source} in ('harvest', 'csv')`),
  ],
);
