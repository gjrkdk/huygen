import { createRoute, z } from "@hono/zod-openapi";
import {
  addClient,
  changeClient,
  checkClientVat,
  deleteClient,
  getWorkspace,
  isEuCountry,
  listClients,
  previewClientCurrencyChange,
  type Actor,
  type CheckVat,
  type ClientName,
  type Database,
  type PresentedClient,
} from "@huygen/domain";
import { createRouter } from "../router";
import {
  Currency,
  Language,
  Problem,
  TaxTreatment,
  fixedPeppolIdentifierInput,
  forbidden,
  freePlanLimit,
  invalidInput,
  json,
  paymentTermDays,
  peppolIdentifierFields,
  unauthenticated,
} from "../schemas";

export const NewClient = z
  .object({
    name: z.string().openapi({ example: "Acme" }),
    street: z.string().openapi({ example: "Keizersgracht 1" }),
    postalCode: z.string().openapi({ example: "1015 CJ" }),
    city: z.string().openapi({ example: "Amsterdam" }),
    country: z.string().openapi({ description: "Two-letter ISO 3166-1 code", example: "NL" }),
    vatNumber: z.string().max(200, "Keep the VAT number under 200 characters.").nullish().openapi({ example: "NL987654321B01" }),
    paymentTermDays: paymentTermDays.nullish()
      .openapi({ description: "Whole days from 0 to 365; leave it out or null to use the workspace's term", example: 14 }),
    fixedTaxTreatment: z.union([TaxTreatment, z.null()]).optional().openapi({
      description:
        "A tax treatment that wins over the suggested one; leave it out or null to follow the suggestion. Exempt needs the reason that goes on the invoice after the exempt prefix of the invoice language, such as \"Exempt from VAT: \". Open drafts of the client follow a change; finalised invoices keep theirs",
    }),
    fixedPeppolIdentifier: fixedPeppolIdentifierInput,
    buyerReference: z
      .string()
      .max(200, "Keep the buyer reference under 200 characters.")
      .nullish()
      .openapi({ description: "The client's reference that goes on its e-invoices, such as a purchase order number", example: "PO-2026-17" }),
    language: Language.optional().openapi({
      description:
        "The language of the client's invoices. Left out on a new client: French when the workspace is in France, else the workspace's default language. Left out on a change: the client keeps its language. Open drafts of the client follow a change; finalised invoices keep theirs",
    }),
    currency: Currency.optional().openapi({
      description:
        "The currency of the client's invoices and of the rates of its projects and tasks. Left out on a new client: the workspace's default currency. Left out on a change: the client keeps its currency. A change is refused once the client has a finalised invoice or credit note; until then the rates of its projects and tasks, its unbilled time entries and its open drafts take the new currency with the same numbers, nothing is converted",
    }),
    invoiceEmailAddresses: z
      .array(z.string().max(320, "Keep each invoice email address under 320 characters."))
      .optional()
      .openapi({
        description:
          "The addresses the client's invoices are emailed to; each must be an email address, and blank ones are left out. Left out on a new client: none. Left out on a change: the client keeps its addresses",
        example: ["billing@acme.example"],
      }),
    attachEInvoice: z.boolean().optional().openapi({
      description:
        "Whether an email with an invoice also carries its e-invoice XML. Left out on a new client: false. Left out on a change: the client keeps its setting",
      example: false,
    }),
  })
  .openapi("NewClient");

const VatCheck = z
  .object({
    valid: z.boolean(),
    checkedAt: z.iso.datetime(),
    consultationNumber: z.string().nullable().openapi({ description: "VIES consultation number, the proof of the check" }),
    name: z.string().nullable().openapi({ description: "The name VIES returned" }),
    address: z.string().nullable().openapi({ description: "The address VIES returned" }),
  })
  .openapi("VatCheck");

export const Client = NewClient.extend({
  id: z.uuid(),
  vatCheck: VatCheck
    .nullable()
    .openapi({
      description:
        "The VIES check of the VAT number; null when the client has not been checked, which includes clients in the workspace's own country, outside the EU, or in a workspace without an EU country",
    }),
  vatNumber: z.string().nullable().openapi({ example: "NL987654321B01" }),
  paymentTermDays: z
    .int()
    .nullable()
    .openapi({ description: "The client's own payment term in days; null to use the workspace's term", example: 14 }),
  fixedTaxTreatment: z.union([TaxTreatment, z.null()]).openapi({
    description: "The tax treatment the user fixed for the client, which wins over the suggested one; null when the client follows the suggestion",
  }),
  suggestedTaxTreatment: TaxTreatment.openapi({
    description:
      "The tax treatment Huygen suggests from the workspace's country, the client's country and whether the client has a VAT number: standard in the workspace's own country, reverse charge in another EU country with a VAT number, standard there without one, and outside scope outside the EU. Always standard when the workspace has no country or one outside the EU. Drafts of the client follow it unless the client has a fixed treatment",
  }),
  ...peppolIdentifierFields,
  buyerReference: z.string().nullable().openapi({ description: "The client's reference that goes on its e-invoices", example: "PO-2026-17" }),
  language: Language.openapi({ description: "The language of the client's invoices; open drafts of the client follow it" }),
  currency: Currency.openapi({ description: "The currency of the client's invoices and of the rates of its projects and tasks" }),
  invoiceEmailAddresses: z
    .array(z.string())
    .openapi({ description: "The addresses the client's invoices are emailed to; empty when it has none", example: ["billing@acme.example"] }),
  attachEInvoice: z.boolean().openapi({ description: "Whether an email with an invoice also carries its e-invoice XML; false for a new client" }),
}).openapi("Client");

export const SavedClient = Client.extend({
  vatWarning: z.enum(["vat_invalid", "vat_unavailable"]).nullable().openapi({
    description:
      "vat_invalid: VIES says the VAT number is not valid. vat_unavailable: VIES could not be reached and nothing was stored. The client is saved either way.",
  }),
}).openapi("SavedClient");

export const ClientByName = z
  .object({ id: z.uuid(), name: z.string().openapi({ example: "Acme" }) })
  .openapi("ClientName", { description: "A client as a member reads it: by name only" });

export const ClientList = z.object({
  clients: z.array(z.union([Client, ClientByName])).openapi({ description: "Each client with its details, or by name only for a member" }),
  viesChecksApply: z.boolean().openapi({ description: "Whether VAT numbers are checked in VIES, which is only for a workspace in an EU country" }),
});

const list = createRoute({
  method: "get",
  path: "/v1/clients",
  summary: "List the clients of the workspace, by name",
  responses: {
    200: { description: "The clients", content: json(ClientList) },
    ...unauthenticated,
  },
});

const add = createRoute({
  method: "post",
  path: "/v1/clients",
  summary: "Add a client to the workspace",
  request: { body: { content: json(NewClient), required: true } },
  responses: {
    201: { description: "The client was added", content: json(SavedClient) },
    ...invalidInput,
    ...freePlanLimit,
    ...unauthenticated,
    ...forbidden,
  },
});

const change = createRoute({
  method: "put",
  path: "/v1/clients/{id}",
  summary: "Change the details of a client",
  description: "Replaces every detail; a VAT number, payment term or fixed tax treatment left out is removed. A language, currency, list of invoice email addresses or attach setting left out is kept. A new currency is refused once the client has a finalised invoice or credit note; until then its rates, unbilled time entries and open drafts change with it, without converting an amount. GET /v1/clients/{id}/currency-change previews what changes.",
  request: {
    params: z.object({ id: z.string().openapi({ format: "uuid" }) }),
    body: { content: json(NewClient), required: true },
  },
  responses: {
    200: { description: "The changed client", content: json(SavedClient) },
    404: { description: "The workspace has no such client", content: json(Problem) },
    ...invalidInput,
    ...unauthenticated,
    ...forbidden,
  },
});

const checkVatAgain = createRoute({
  method: "post",
  path: "/v1/clients/{id}/vat-check",
  summary: "Check the client's VAT number in VIES again",
  description:
    "Runs the check and stores the result with its consultation number. Does nothing for a client without a VAT number, in the workspace's own country, outside the EU, or in a workspace without an EU country. When VIES is unavailable nothing is stored and the warning says so.",
  request: { params: z.object({ id: z.string().openapi({ format: "uuid" }) }) },
  responses: {
    200: { description: "The client with the result of the check", content: json(SavedClient) },
    404: { description: "The workspace has no such client", content: json(Problem) },
    ...unauthenticated,
    ...forbidden,
  },
});

const CurrencyChange = z
  .object({
    problem: z.string().nullable().openapi({
      description: "Why the currency cannot be changed, which is once the client has a finalised invoice or credit note; null when it can",
    }),
    rates: z.int().openapi({ description: "How many rates of the client's projects and tasks change currency with it" }),
    unbilledTimeEntries: z.int().openapi({ description: "How many unbilled time entries of its projects change currency with it, those on its open drafts included" }),
    drafts: z.int().openapi({ description: "How many open drafts change currency with it" }),
  })
  .openapi("CurrencyChange");

const previewCurrencyChange = createRoute({
  method: "get",
  path: "/v1/clients/{id}/currency-change",
  summary: "Preview what changes with a change of the client's currency",
  description: "Counts what takes the new currency with the same numbers; the counts are 0 when the currency cannot be changed. Nothing is changed here; change the currency with PUT /v1/clients/{id}.",
  request: { params: z.object({ id: z.string().openapi({ format: "uuid" }) }) },
  responses: {
    200: { description: "What changes with the currency", content: json(CurrencyChange) },
    404: { description: "The workspace has no such client", content: json(Problem) },
    ...unauthenticated,
    ...forbidden,
  },
});

const remove = createRoute({
  method: "delete",
  path: "/v1/clients/{id}",
  summary: "Delete a client without projects and invoices",
  description: "A draft counts as an invoice. The projects of a client are never deleted along with it. A later import treats the client as one it has not seen. Keeps working while the workspace is read only.",
  request: { params: z.object({ id: z.string().openapi({ format: "uuid" }) }) },
  responses: {
    204: { description: "The client was deleted" },
    404: { description: "The workspace has no such client", content: json(Problem) },
    409: { description: "The client has projects, invoices or drafts; the error says which", content: json(Problem) },
    ...unauthenticated,
    ...forbidden,
  },
});

function listed(client: PresentedClient | ClientName) {
  return "street" in client ? representation(client) : client;
}

function representation({
  id,
  name,
  street,
  postalCode,
  city,
  country,
  vatNumber,
  paymentTermDays,
  vatValid,
  vatCheckedAt,
  vatConsultationNumber,
  vatRegisteredName,
  vatRegisteredAddress,
  fixedTaxTreatment,
  suggestedTaxTreatment,
  fixedPeppolIdentifier,
  derivedPeppolIdentifier,
  peppolIdentifier,
  buyerReference,
  language,
  currency,
  invoiceEmailAddresses,
  attachEInvoice,
}: PresentedClient) {
  const vatCheck =
    vatValid === null || vatCheckedAt === null
      ? null
      : {
          valid: vatValid,
          checkedAt: vatCheckedAt.toISOString(),
          consultationNumber: vatConsultationNumber,
          name: vatRegisteredName,
          address: vatRegisteredAddress,
        };
  return {
    id,
    name,
    street,
    postalCode,
    city,
    country,
    vatNumber,
    paymentTermDays,
    vatCheck,
    fixedTaxTreatment,
    suggestedTaxTreatment,
    fixedPeppolIdentifier,
    derivedPeppolIdentifier,
    peppolIdentifier,
    buyerReference,
    language,
    currency,
    invoiceEmailAddresses,
    attachEInvoice,
  };
}

function savedRepresentation(client: PresentedClient & { vatWarning: "vat_invalid" | "vat_unavailable" | null }) {
  return { ...representation(client), vatWarning: client.vatWarning };
}

export async function clientList(database: Database, actor: Actor) {
  const clients = await listClients(database, actor);
  const { country } = await getWorkspace(database, actor);
  return { clients: clients.map(listed), viesChecksApply: isEuCountry(country) };
}

export async function addedClient(database: Database, actor: Actor, input: z.infer<typeof NewClient>, checkVat: CheckVat, billing: boolean) {
  return savedRepresentation(await addClient(database, actor, input, checkVat, { billing }));
}

export function clientRoutes(database: Database, checkVat: CheckVat, billing: boolean) {
  return createRouter()
    .openapi(list, async (c) => c.json(await clientList(database, c.get("actor")), 200))
    .openapi(add, async (c) => c.json(await addedClient(database, c.get("actor"), c.req.valid("json"), checkVat, billing), 201))
    .openapi(change, async (c) => {
      const client = await changeClient(database, c.get("actor"), c.req.valid("param").id, c.req.valid("json"), checkVat);
      return c.json(savedRepresentation(client), 200);
    })
    .openapi(previewCurrencyChange, async (c) => {
      return c.json(await previewClientCurrencyChange(database, c.get("actor"), c.req.valid("param").id), 200);
    })
    .openapi(checkVatAgain, async (c) => {
      const client = await checkClientVat(database, c.get("actor"), c.req.valid("param").id, checkVat);
      return c.json(savedRepresentation(client), 200);
    })
    .openapi(remove, async (c) => {
      await deleteClient(database, c.get("actor"), c.req.valid("param").id);
      return c.body(null, 204);
    });
}
