import { createRoute, z } from "@hono/zod-openapi";
import {
  connectToPeppol,
  getPeppolConnection,
  lookUpPeppolRecipient,
  PeppolNotConfigured,
  type Database,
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
  request: { params: z.object({ id: z.string().openapi({ format: "uuid" }) }) },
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
    );
}
