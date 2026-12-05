import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  date,
  foreignKey,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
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

export const roles = ["owner", "admin", "member"] as const;

export type Role = (typeof roles)[number];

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
    createdAt: createdAt(),
  },
  (table) => [
    check("workspaces_country_check", sql`${table.country} ~ '^[A-Z]{2}$'`),
    check(
      "workspaces_default_vat_rate_check",
      sql`${table.defaultVatRateBasisPoints} between 0 and 10000`,
    ),
  ],
);

export const members = pgTable(
  "members",
  {
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    role: text("role", { enum: roles }).notNull(),
    createdAt: createdAt(),
  },
  (table) => [
    primaryKey({ columns: [table.workspaceId, table.userId] }),
    index("members_user_id_index").on(table.userId),
    check("members_role_check", sql`${table.role} in ('owner', 'admin', 'member')`),
  ],
);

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
    createdAt: createdAt(),
  },
  (table) => [
    primaryKey({ columns: [table.workspaceId, table.id] }),
    check("clients_country_check", sql`${table.country} ~ '^[A-Z]{2}$'`),
    check("clients_name_check", sql`btrim(${table.name}) <> ''`),
  ],
);

export const projects = pgTable(
  "projects",
  {
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    id: uuid("id").notNull().defaultRandom(),
    clientId: uuid("client_id").notNull(),
    name: text("name").notNull(),
    hourlyRateAmount: integer("hourly_rate_amount").notNull(),
    hourlyRateCurrency: text("hourly_rate_currency").notNull(),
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
    check("projects_hourly_rate_amount_check", sql`${table.hourlyRateAmount} >= 0`),
    check("projects_hourly_rate_currency_check", sql`${table.hourlyRateCurrency} ~ '^[A-Z]{3}$'`),
  ],
);

export const timeEntries = pgTable(
  "time_entries",
  {
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    id: uuid("id").notNull().defaultRandom(),
    userId: text("user_id").notNull(),
    projectId: uuid("project_id").notNull(),
    date: date("date", { mode: "string" }).notNull(),
    durationMinutes: integer("duration_minutes").notNull(),
    note: text("note"),
    startsAt: timestamp("starts_at", { withTimezone: true }),
    endsAt: timestamp("ends_at", { withTimezone: true }),
    hourlyRateAmount: integer("hourly_rate_amount").notNull(),
    hourlyRateCurrency: text("hourly_rate_currency").notNull(),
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
    index("time_entries_workspace_id_user_id_date_index").on(table.workspaceId, table.userId, table.date),
    index("time_entries_workspace_id_project_id_index").on(table.workspaceId, table.projectId),
    check("time_entries_duration_minutes_check", sql`${table.durationMinutes} between 1 and 1440`),
    check("time_entries_ends_after_start_check", sql`${table.endsAt} > ${table.startsAt}`),
    check("time_entries_hourly_rate_amount_check", sql`${table.hourlyRateAmount} >= 0`),
    check("time_entries_hourly_rate_currency_check", sql`${table.hourlyRateCurrency} ~ '^[A-Z]{3}$'`),
  ],
);

export const auditActions = ["time_entry.added", "time_entry.changed", "time_entry.deleted"] as const;

export type AuditAction = (typeof auditActions)[number];

export const auditRecords = pgTable(
  "audit_records",
  {
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    id: uuid("id").notNull().defaultRandom(),
    actorUserId: text("actor_user_id").notNull(),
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
      sql`${table.action} in ('time_entry.added', 'time_entry.changed', 'time_entry.deleted')`,
    ),
  ],
);
