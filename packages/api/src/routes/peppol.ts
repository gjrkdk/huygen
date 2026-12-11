import { createRoute, z } from "@hono/zod-openapi";
import {
  connectToPeppol,
  getPeppolConnection,
  getPeppolSending,
  lookUpPeppolRecipient,
  sendViaPeppol,
  PeppolNotConfigured,
  type Database,
  type PeppolSending as DomainPeppolSending,
  type PeppolTransport,
} from "@huygen/domain";
import { createRouter } from "../router";
import { PeppolIdentifier, Problem, forbidden, invalidInput, json, unauthenticated } from "../schemas";

const notConfigured = "Peppol is not set up on this server";

const PeppolConnection = z
  .object({
    available: z.boolean().openapi({
      description: "Whether this server has a Peppol access point provider set up; without one, no Peppol action is possible",
      example: true,
    }),
    status: z.enum(["not_connected", "pending", "verified"]).openapi({
      description:
        "not_connected until the workspace connects; pending while the provider waits for the identity check; verified once the provider verified the workspace",
      example: "pending",
    }),
    verificationUrl: z.string().nullable().openapi({
      description: "The provider's link where an authorised representative completes the identity check; only while pending",
      example: "https://app.recommand.eu/verify/c_01JQZ8X0M4T7RB6K9V2NDHW3PA",
    }),
  })
  .openapi("PeppolConnection");

const PeppolRecipient = z
  .object({
    status: z.enum(["can_receive", "not_on_peppol", "no_identifier", "unavailable"]).openapi({
      description:
        "can_receive when the client's Peppol identifier is found on Peppol; not_on_peppol when it is not; no_identifier when the client has no Peppol identifier to look up; unavailable when the lookup could not be done",
      example: "can_receive",
    }),
    identifier: z.union([PeppolIdentifier, z.null()]).openapi({ description: "The client's Peppol identifier that was looked up" }),
  })
  .openapi("PeppolRecipient");

const PeppolSendEvent = z
  .object({
    attemptId: z.uuid().openapi({ description: "The send attempt this event belongs to; an attempt starts with its first event" }),
    occurredAt: z.iso.datetime().openapi({ example: "2026-12-03T21:30:00.000Z" }),
    status: z.enum(["not_on_peppol", "sending", "delivered", "failed"]).openapi({
      description:
        "not_on_peppol when the lookup found the client cannot receive, so nothing was sent; sending once the provider took the invoice; delivered or failed when the provider reports the outcome",
      example: "sending",
    }),
    recipient: PeppolIdentifier.openapi({ description: "The client's Peppol identifier the invoice was addressed to" }),
    documentId: z.string().nullable().openapi({ description: "The provider's id of the sent document; null when nothing was sent" }),
    reason: z.string().nullable().openapi({
      description: "Why nothing was sent or why sending failed; null otherwise",
      example: "The client cannot receive invoices over Peppol. Send the PDF to the client yourself.",
    }),
  })
  .openapi("PeppolSendEvent");

const PeppolSending = z
  .object({
    status: PeppolSendEvent.shape.status.nullable().openapi({ description: "The status of the last event; null when never sent" }),
    canSend: z.boolean().openapi({
      description: "Whether the invoice can be sent now: when never sent, after a failure, or after the client was not on Peppol",
    }),
    history: z.array(PeppolSendEvent).openapi({ description: "Every event of the append-only send log, oldest first" }),
  })
  .openapi("PeppolSending");

const invoiceId = z.object({ id: z.string().openapi({ format: "uuid" }) });

const showSending = createRoute({
  method: "get",
  path: "/v1/invoices/{id}/peppol-sending",
  summary: "Show the Peppol status and send history of an invoice",
  description:
    "While the last attempt is sending, reads the document's status from the provider; a delivered or failed outcome is added to the send log with an audit record. Without a provider, shows the stored log.",
  request: { params: invoiceId },
  responses: {
    200: { description: "The Peppol status and history", content: json(PeppolSending) },
    404: { description: "The workspace has no such invoice", content: json(Problem) },
    ...unauthenticated,
  },
});

const sendInvoice = createRoute({
  method: "post",
  path: "/v1/invoices/{id}/peppol-sending",
  summary: "Send a finalised invoice or credit note over Peppol",
  description:
    "Never automatic. Needs a verified workspace, a Peppol identifier for the client and the invoice's stored XML. Looks the client up first: when it cannot receive, nothing is sent and the log records not_on_peppol with a message to send the PDF. Otherwise hands the stored XML bytes, unchanged, to the provider. Every attempt is added to the append-only send log with an audit record. An invoice is sent once; it can be sent again only after a failure or after the client was not on Peppol.",
  request: { params: invoiceId },
  responses: {
    200: { description: "The Peppol status and history after this attempt", content: json(PeppolSending) },
    404: {
      description: `The workspace has no such invoice, the invoice has no stored XML, or ${notConfigured.toLowerCase()}`,
      content: json(Problem),
    },
    409: {
      description: "The workspace is not verified, the client has no Peppol identifier, or the invoice is already sent or on its way",
      content: json(Problem),
    },
    503: { description: "The provider could not be reached for the lookup; nothing was sent or recorded", content: json(Problem) },
    ...unauthenticated,
  },
});

function representationOf({ status, canSend, history }: DomainPeppolSending) {
  return { status, canSend, history: history.map((event) => ({ ...event, occurredAt: event.occurredAt.toISOString() })) };
}

const showConnection = createRoute({
  method: "get",
  path: "/v1/workspace/peppol-connection",
  summary: "Show whether the workspace is connected to Peppol and verified by the provider",
  description: "Reads the verification status from the provider when the workspace is connected; a change is stored with an audit record.",
  responses: { 200: { description: "The Peppol connection", content: json(PeppolConnection) }, ...unauthenticated },
});

const connect = createRoute({
  method: "post",
  path: "/v1/workspace/peppol-connection",
  summary: "Connect the workspace to Peppol",
  description:
    "Requires the owner or admin role. Registers the workspace with the access point provider to send only, never to receive, and gives the link to the provider's identity check. A workspace is registered once; connecting again shows the connection. Needs the company name, address, country and a Peppol identifier in the settings.",
  responses: {
    200: { description: "The Peppol connection", content: json(PeppolConnection) },
    404: { description: notConfigured, content: json(Problem) },
    503: { description: "The provider could not be reached", content: json(Problem) },
    ...invalidInput,
    ...unauthenticated,
    ...forbidden,
  },
});

const lookUpRecipient = createRoute({
  method: "get",
  path: "/v1/invoices/{id}/peppol-recipient",
  summary: "Look up whether the client of an invoice can receive on Peppol",
  description: "Looks up the client's Peppol identifier as it is now in the Peppol network, through the provider.",
  request: { params: invoiceId },
  responses: {
    200: { description: "Whether the client can receive on Peppol", content: json(PeppolRecipient) },
    404: { description: `The workspace has no such invoice, or ${notConfigured.toLowerCase()}`, content: json(Problem) },
    ...unauthenticated,
  },
});

function required(transport: PeppolTransport | null) {
  if (transport === null) throw new PeppolNotConfigured();
  return transport;
}

export function peppolRoutes(database: Database, transport: PeppolTransport | null) {
  const available = transport !== null;
  return createRouter()
    .openapi(showConnection, async (c) =>
      c.json({ available, ...(await getPeppolConnection(database, c.get("actor"), transport)) }, 200),
    )
    .openapi(connect, async (c) =>
      c.json({ available, ...(await connectToPeppol(database, c.get("actor"), required(transport))) }, 200),
    )
    .openapi(lookUpRecipient, async (c) =>
      c.json(await lookUpPeppolRecipient(database, c.get("actor"), c.req.valid("param").id, required(transport)), 200),
    )
    .openapi(showSending, async (c) =>
      c.json(representationOf(await getPeppolSending(database, c.get("actor"), c.req.valid("param").id, transport)), 200),
    )
    .openapi(sendInvoice, async (c) =>
      c.json(representationOf(await sendViaPeppol(database, c.get("actor"), c.req.valid("param").id, required(transport))), 200),
    );
}
