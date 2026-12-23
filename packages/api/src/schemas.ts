import { z, type OpenAPIHono } from "@hono/zod-openapi";
import { accessLevels, calendarLinkRefusalReasons, currencies, currencyProblem, languageProblem, languages, peppolIdentifierProblem, peppolSendStatuses, taxTreatments, timeEntrySources } from "@huygen/domain";

export const Problem = z
  .object({ error: z.string().openapi({ example: "Sign in to continue." }) })
  .openapi("Problem");

export const signInRequired = {
  401: { description: "There is no valid session", content: { "application/json": { schema: Problem } } },
} as const;

export const unauthenticated = {
  ...signInRequired,
  403: { description: "The user is no longer in any workspace", content: { "application/json": { schema: Problem } } },
} as const;

export const InvalidInput = z
  .object({
    error: z.string().openapi({ example: "Some fields are not filled in correctly." }),
    fields: z
      .record(z.string(), z.string())
      .openapi({ example: { companyName: "Enter the company name." } }),
    reason: z.enum(calendarLinkRefusalReasons).optional().openapi({ description: "Only when a calendar link is refused: why" }),
  })
  .openapi("InvalidInput");

export function registerInvalidInput(registry: OpenAPIHono["openAPIRegistry"]) {
  registry.register("InvalidInput", InvalidInput);
  registry.registerComponent("responses", "InvalidInput", {
    description: "The input is invalid; a message per field that is not filled in correctly",
    content: { "application/json": { schema: { $ref: "#/components/schemas/InvalidInput" } } },
  });
}

export const invalidInput = {
  422: { $ref: "#/components/responses/InvalidInput" },
} as const;

export const forbidden = {
  403: {
    description: "The role of the session does not allow this, or the user is no longer in any workspace",
    content: { "application/json": { schema: Problem } },
  },
} as const;

export const FreePlanLimitProblem = z
  .object({
    error: z.string().openapi({
      example: "The free plan has at most 2 clients. Adding another client needs the paid plan: upgrade on the plan page in the settings.",
    }),
    limit: z.enum(["members", "clients", "peppol"]).openapi({ description: "The limit of the free plan this would go past" }),
    canUpgrade: z.boolean().openapi({ description: "Whether the session is the owner, who can upgrade; admins ask the owner" }),
  })
  .openapi("FreePlanLimitProblem");

export const LimitExcess = z
  .object({
    limit: z.enum(["members", "clients"]).openapi({ description: "The limit of the free plan the workspace is above" }),
    count: z.int().openapi({ description: "How many members or clients the workspace has", example: 3 }),
  })
  .openapi("LimitExcess");

export const WorkspaceReadOnlyProblem = z
  .object({
    error: z.string().openapi({
      example:
        "This workspace is read only: it has 2 members, and the free plan has one, the owner. To make changes again, upgrade on the plan page in the settings, or remove members.",
    }),
    readOnly: z.literal(true),
    excesses: z.array(LimitExcess),
    canUpgrade: z.boolean().openapi({ description: "Whether the session is the owner, who can upgrade or remove members; others ask the owner" }),
  })
  .openapi("WorkspaceReadOnlyProblem");

export function registerPaidPlanNeeded(registry: OpenAPIHono["openAPIRegistry"]) {
  registry.register("WorkspaceReadOnlyProblem", WorkspaceReadOnlyProblem);
  registry.register("FreePlanLimitProblem", FreePlanLimitProblem);
  registry.registerComponent("responses", "PaidPlanNeeded", {
    description:
      "On a server with billing: the workspace is on the free plan and this needs the paid plan, or the workspace is above a limit of the free plan and so read only until the owner upgrades or brings it back within the limits",
    content: {
      "application/json": {
        schema: { oneOf: [{ $ref: "#/components/schemas/FreePlanLimitProblem" }, { $ref: "#/components/schemas/WorkspaceReadOnlyProblem" }] },
      },
    },
  });
}

export const freePlanLimit = {
  402: { $ref: "#/components/responses/PaidPlanNeeded" },
} as const;

const machineToken = "MachineToken";

export function registerMachineToken(registry: OpenAPIHono["openAPIRegistry"]) {
  registry.registerComponent("securitySchemes", machineToken, {
    type: "http",
    scheme: "bearer",
    description: "The token of a machine, shown once when the user adds the machine on their profile. It can only report agent events for that user.",
  });
}

export const withMachineToken = [{ [machineToken]: [] }];

export const signUpLimited = {
  429: {
    description: "This address made as many sign up attempts within the last hour as the server allows, refused ones included; try again later",
    content: { "application/json": { schema: Problem } },
  },
} as const;

export const AccessLevel = z
  .enum(accessLevels, { error: "Choose full access or read only." })
  .openapi("AccessLevel", { description: "full: every tool; read_only: the reading tools only" });

export const json = <T extends z.ZodType>(schema: T) => ({ "application/json": { schema } });

export const Currency = z.enum(currencies, { error: currencyProblem }).openapi("Currency", {
  description: "ISO 4217 code: EUR or a currency the European Central Bank publishes a reference rate for",
  example: "USD",
});

export const Money = z
  .object({
    amount: z.number().openapi({
      description: "In the currency's minor unit, a whole number of at least 0: cents for EUR or USD, whole yen for JPY",
      example: 9550,
    }),
    currency: Currency.openapi({ example: "EUR" }),
  })
  .openapi("Money");

export const Task = z
  .object({
    id: z.uuid(),
    name: z.string().openapi({ example: "Development" }),
    billable: z.boolean().openapi({ description: "Whether time on this task is billable", example: true }),
    archived: z
      .boolean()
      .openapi({ description: "Whether the task is archived; then it can no longer be chosen for a time entry", example: false }),
  })
  .openapi("Task");

export const date = z.string().openapi({ description: "A calendar date as YYYY-MM-DD", example: "2026-12-04" });

export const timeZone = z.string().openapi({ description: "The user's time zone, an IANA name", example: "Europe/Amsterdam" });

export function todayQuery(use: string) {
  return z.object({
    today: date.optional().openapi({
      description: `The user's local date, ${use}. When left out, today's date in UTC is used.`,
      example: "2026-12-10",
    }),
  });
}

export const EntryDetails = z.object({
  projectId: z.string().openapi({ format: "uuid" }),
  taskId: z.string().nullish().openapi({
    format: "uuid",
    description: "A task available on the project; leave it out, null or empty for no task",
  }),
  date,
  note: z.string().nullish().openapi({ example: "Kick-off meeting" }),
});

export const Person = z
  .object({
    id: z.string().openapi({ description: "The user id of the member whose time it is" }),
    name: z.string().openapi({
      description: 'The person\'s name, or their email address while they have none, followed by " (removed)" once they left the workspace or were removed',
      example: "Grace Hopper",
    }),
  })
  .openapi("Person");

export const personId = z.string().optional().openapi({
  description: "A member of the workspace, by user id. Only the owner and admins can name someone other than themselves",
});

export const TimeEntry = z
  .object({
    id: z.uuid(),
    date,
    durationMinutes: z
      .number()
      .nullable()
      .openapi({ description: "In whole minutes; null while the timer of the entry runs", example: 90 }),
    minutesBeforeRun: z.number().openapi({
      description:
        "While a resumed entry runs, the minutes it had before this run, which its duration gets on top of the new run when the timer stops; otherwise 0",
      example: 0,
    }),
    startsAt: z.iso
      .datetime()
      .nullable()
      .openapi({
        description: "When the latest run of the timer of the entry started; null for an entry added with a duration and never resumed",
      }),
    note: z.string().nullable().openapi({ example: "Kick-off meeting" }),
    person: Person,
    project: z.object({
      id: z.uuid(),
      name: z.string().openapi({ example: "Website" }),
      client: z.object({ id: z.uuid(), name: z.string().openapi({ example: "Acme" }) }),
    }),
    hourlyRate: Money.optional().openapi({
      description: "The project's hourly rate when the entry was added or moved to that project; left out for a member, who sees no rates",
    }),
    task: Task.nullable(),
    onInvoice: z.boolean().openapi({
      description: "Whether the entry is on an invoice, in Huygen or in another tool; then it can no longer be changed or deleted",
    }),
    invoicedElsewhere: z
      .object({
        tool: z.string().openapi({ description: "The tool the entry was invoiced in", example: "Harvest" }),
        number: z.string().nullable().openapi({ description: "The number of the invoice in that tool, if the tool gave one", example: "1001" }),
      })
      .nullable()
      .openapi({
        description:
          "Where the entry was invoiced before it was imported; such an entry is locked, is not unbilled time and no draft takes it. null for an entry not invoiced in another tool",
      }),
    source: z.enum(timeEntrySources).openapi({
      description:
        "Where the entry was last added or changed: web for the web app, api for the REST API, mcp for an app connected through MCP, import for an entry an import created and nobody changed since, calendar for an approved calendar suggestion nobody changed since, activity for an approved activity suggestion nobody changed since, agent for a booked agent session nobody changed since. It never appears on an invoice",
      example: "web",
    }),
    sourceApp: z.string().nullable().openapi({
      description:
        "The name of the app connected through MCP that last added or changed the entry, or of the tool an imported entry came from, such as Harvest; null for any other source",
      example: null,
    }),
  })
  .openapi("TimeEntry");

const paymentTermProblem = { error: "Enter a payment term in whole days, from 0 to 365." };

export const paymentTermDays = z.int(paymentTermProblem).min(0, paymentTermProblem).max(365, paymentTermProblem);

export const TaxTreatment = z
  .discriminatedUnion("kind", [
    z.object({ kind: z.enum(taxTreatments).exclude(["exempt"]) }),
    z.object({
      kind: z.literal("exempt"),
      reason: z
        .string()
        .max(500, "Keep the exemption reason under 500 characters.")
        .openapi({ description: "Why the invoice is exempt, as it goes on the invoice" }),
    }),
  ])
  .openapi("TaxTreatment", {
    description:
      "How tax applies to a whole invoice: standard charges each line's rate, reverse charge leaves the tax to the client, outside scope charges none, and exempt charges none for the reason given",
    example: { kind: "reverse_charge" },
  });

export const Language = z.enum(languages, { error: languageProblem }).openapi({ example: "nl" });

const peppolIdentifierError = { error: peppolIdentifierProblem };

export const PeppolIdentifier = z
  .object({
    scheme: z.string(peppolIdentifierError).openapi({
      description: "The four-digit scheme of the Peppol participant identifier (ISO 6523 ICD), such as 0208 for a Belgian enterprise number",
      example: "0208",
    }),
    value: z
      .string(peppolIdentifierProblem)
      .max(200, "Keep the Peppol identifier under 200 characters.")
      .openapi({ description: "The identifier within the scheme", example: "0123456789" }),
  }, peppolIdentifierError)
  .openapi("PeppolIdentifier");

const derivedPeppolIdentifierDescription =
  "The Peppol identifier Huygen derives from the country and number: a Belgian VAT or enterprise number gives 0208 with the enterprise number, a Dutch registration number gives 0106, and another EU VAT number gives the VAT scheme of its country. Null when there is no number or the country has no VAT scheme";

export const peppolIdentifierFields = {
  fixedPeppolIdentifier: z.union([PeppolIdentifier, z.null()]).openapi({
    description: "The Peppol identifier the user set, which wins over the derived one; null to use the derived one",
  }),
  derivedPeppolIdentifier: z.union([PeppolIdentifier, z.null()]).openapi({ description: derivedPeppolIdentifierDescription }),
  peppolIdentifier: z.union([PeppolIdentifier, z.null()]).openapi({
    description: "The Peppol identifier that applies: the one the user set, else the derived one",
  }),
};

export const fixedPeppolIdentifierInput = z.union([PeppolIdentifier, z.null()]).optional().openapi({
  description:
    "A Peppol identifier that wins over the derived one; leave it out or null to use the derived one. Clearing the number clears a derived identifier but keeps this one",
});

export const PeppolSendStatus = z.enum(peppolSendStatuses).openapi({
  description:
    "not_on_peppol when the lookup found the client cannot receive, so nothing was sent; sending once the provider took the invoice; delivered or failed when the provider reports the outcome",
  example: "sending",
});

export const startsOn = z.string().openapi({ description: "A calendar date as YYYY-MM-DD", example: "2026-12-01" });

export const startsTodayByDefault = startsOn.optional().openapi({
  description:
    "A calendar date as YYYY-MM-DD. Send the user's local date for today; when left out, today's date in UTC is used.",
});
