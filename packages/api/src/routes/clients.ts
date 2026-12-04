import { OpenAPIHono, createRoute, z } from "@hono/zod-openapi";
import { addClient, listClients, type Database } from "@huygen/domain";
import type { ApiEnv } from "../env";
import { Problem, unauthenticated } from "../schemas";

const NewClient = z
  .object({
    name: z.string().openapi({ example: "Acme" }),
    street: z.string().openapi({ example: "Keizersgracht 1" }),
    postalCode: z.string().openapi({ example: "1015 CJ" }),
    city: z.string().openapi({ example: "Amsterdam" }),
    country: z.string().openapi({ description: "Two-letter ISO 3166-1 code", example: "NL" }),
  })
  .openapi("NewClient");

const Client = NewClient.extend({ id: z.uuid() }).openapi("Client");

const json = <T extends z.ZodType>(schema: T) => ({ "application/json": { schema } });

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
    422: { description: "The client is incomplete or has an invalid country", content: json(Problem) },
    ...unauthenticated,
  },
});

function representation({ id, name, street, postalCode, city, country }: z.infer<typeof Client>) {
  return { id, name, street, postalCode, city, country };
}

export function clientRoutes(database: Database) {
  return new OpenAPIHono<ApiEnv>()
    .openapi(list, async (c) => {
      const clients = await listClients(database, c.get("actor"));
      return c.json({ clients: clients.map(representation) }, 200);
    })
    .openapi(add, async (c) => {
      const client = await addClient(database, c.get("actor"), c.req.valid("json"));
      return c.json(representation(client), 201);
    });
}
