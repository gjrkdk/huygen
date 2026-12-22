import { createRoute, z } from "@hono/zod-openapi";
import { addMachine, changeMachine, listMachines, revokeMachine, type Database, type Identity, type Machine as StoredMachine } from "@huygen/domain";
import { createRouter } from "../router";
import { invalidInput, json, Problem, unauthenticated } from "../schemas";

const typesPrompts = z.boolean({ error: "Say whether you type the prompts on this machine yourself." }).openapi({
  description: "Whether the user types the prompts on this machine themselves; false for a server that runs agents on its own. It counts for everything the machine reported",
});

const name = z.string({ error: "Enter a name for the machine." }).openapi({ description: "At most 100 characters", example: "Laptop" });

const Machine = z
  .object({
    id: z.uuid(),
    name,
    typesPrompts,
    addedAt: z.iso.datetime(),
    lastReportedAt: z.iso.datetime().nullable().openapi({ description: "When Huygen last received an agent event from the machine; null when it has not yet" }),
    revokedAt: z.iso.datetime().nullable().openapi({ description: "When the user revoked the machine, which deleted its token; null while it can report" }),
  })
  .openapi("Machine");

const MachineDetails = z.object({ name, typesPrompts }).openapi("MachineDetails");

const AddedMachine = z
  .object({
    machine: Machine,
    token: z.string().openapi({ description: "The token the machine reports with. This is the only answer that shows it: Huygen keeps a hash of it" }),
  })
  .openapi("AddedMachine");

const Machines = z
  .object({
    machines: z.array(Machine).openapi({ description: "The machine added first comes first; revoked machines stay listed" }),
    address: z.string().openapi({ format: "uri", description: "The address of this Huygen, which the machines report to", example: "https://huygen.example.com" }),
  })
  .openapi("Machines");

const path = z.object({ id: z.string().openapi({ format: "uuid" }) });

const notFound = { 404: { description: "The user has no such machine", content: json(Problem) } };

const list = createRoute({
  method: "get",
  path: "/v1/profile/machines",
  summary: "List the machines whose coding agents report to Huygen for the signed in user",
  description: "Machines belong to the user, not to a workspace: nobody else sees them, the owner and admins included.",
  responses: { 200: { description: "The machines", content: json(Machines) }, ...unauthenticated },
});

const add = createRoute({
  method: "post",
  path: "/v1/profile/machines",
  summary: "Add a machine and get its token once",
  request: { body: { content: json(MachineDetails), required: true } },
  responses: { 201: { description: "The machine and its token", content: json(AddedMachine) }, ...invalidInput, ...unauthenticated },
});

const change = createRoute({
  method: "put",
  path: "/v1/profile/machines/{id}",
  summary: "Rename a machine and change the answer about prompts",
  request: { params: path, body: { content: json(MachineDetails), required: true } },
  responses: { 200: { description: "The changed machine", content: json(Machine) }, ...notFound, ...invalidInput, ...unauthenticated },
});

const revoke = createRoute({
  method: "delete",
  path: "/v1/profile/machines/{id}/token",
  summary: "Revoke a machine",
  description: "Deletes the token of the machine, so it can report nothing anymore. The machine stays listed as revoked, with what it reported.",
  request: { params: path },
  responses: { 204: { description: "The machine is revoked" }, ...notFound, ...unauthenticated },
});

function representation({ addedAt, lastReportedAt, revokedAt, ...machine }: StoredMachine) {
  return {
    ...machine,
    addedAt: addedAt.toISOString(),
    lastReportedAt: lastReportedAt?.toISOString() ?? null,
    revokedAt: revokedAt?.toISOString() ?? null,
  };
}

export function machineRoutes(database: Database, identity: Identity) {
  return createRouter()
    .openapi(list, async (c) =>
      c.json({ machines: (await listMachines(database, c.get("actor"))).map(representation), address: identity.appUrlOf(c.req.raw) }, 200),
    )
    .openapi(add, async (c) => {
      const { machine, token } = await addMachine(database, c.get("actor"), c.req.valid("json"));
      return c.json({ machine: representation(machine), token }, 201);
    })
    .openapi(change, async (c) => c.json(representation(await changeMachine(database, c.get("actor"), c.req.valid("param").id, c.req.valid("json"))), 200))
    .openapi(revoke, async (c) => {
      await revokeMachine(database, c.get("actor"), c.req.valid("param").id);
      return c.body(null, 204);
    });
}
