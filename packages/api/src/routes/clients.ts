import { createRoute, z } from "@hono/zod-openapi";
import { addClient, changeClient, listClients, type Database } from "@huygen/domain";
import { createRouter } from "../router";
import { Problem, invalidInput, json, unauthenticated } from "../schemas";

const NewClient = z
  .object({
    name: z.string().openapi({ example: "Acme" }),
    street: z.string().openapi({ example: "Keizersgracht 1" }),
    postalCode: z.string().openapi({ example: "1015 CJ" }),
    city: z.string().openapi({ example: "Amsterdam" }),
    country: z.string().openapi({ description: "Two-letter ISO 3166-1 code", example: "NL" }),
    vatNumber: z.string().max(200, "Keep the VAT number under 200 characters.").nullish().openapi({ example: "NL987654321B01" }),
    paymentTermDays: z
      .number({ error: "Enter the payment term as a number of days." })
      .nullish()
      .openapi({ description: "Whole days from 0 to 365; leave it out or null to use the workspace's term", example: 14 }),
  })
  .openapi("NewClient");

const Client = NewClient.extend({
  id: z.uuid(),
  vatNumber: z.string().nullable().openapi({ example: "NL987654321B01" }),
  paymentTermDays: z
    .number()
    .nullable()
    .openapi({ description: "The client's own payment term in days; null to use the workspace's term", example: 14 }),
}).openapi("Client");

const list = createRoute({
  method: "get",
  path: "/v1/clients",
  summary: "List the clients of the workspace, by name",
  responses: {
    200: { description: "The clients", content: json(z.object({ clients: z.array(Client) })) },
    ...unauthenticated,
  },
});

const add = createRoute({
  method: "post",
  path: "/v1/clients",
  summary: "Add a client to the workspace",
  request: { body: { content: json(NewClient), required: true } },
  responses: {
    201: { description: "The client was added", content: json(Client) },
    ...invalidInput,
    ...unauthenticated,
  },
});

const change = createRoute({
  method: "put",
  path: "/v1/clients/{id}",
  summary: "Change the details of a client",
  description: "Replaces every detail; a VAT number or payment term left out is removed.",
  request: {
    params: z.object({ id: z.string().openapi({ format: "uuid" }) }),
    body: { content: json(NewClient), required: true },
  },
  responses: {
    200: { description: "The changed client", content: json(Client) },
    404: { description: "The workspace has no such client", content: json(Problem) },
    ...invalidInput,
    ...unauthenticated,
  },
});

function representation({ id, name, street, postalCode, city, country, vatNumber, paymentTermDays }: z.infer<typeof Client>) {
  return { id, name, street, postalCode, city, country, vatNumber, paymentTermDays };
}

export function clientRoutes(database: Database) {
  return createRouter()
    .openapi(list, async (c) => {
      const clients = await listClients(database, c.get("actor"));
      return c.json({ clients: clients.map(representation) }, 200);
    })
    .openapi(add, async (c) => {
      const client = await addClient(database, c.get("actor"), c.req.valid("json"));
      return c.json(representation(client), 201);
    })
    .openapi(change, async (c) => {
      const client = await changeClient(database, c.get("actor"), c.req.valid("param").id, c.req.valid("json"));
      return c.json(representation(client), 200);
    });
}
