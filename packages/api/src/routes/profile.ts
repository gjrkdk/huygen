import { createRoute, z } from "@hono/zod-openapi";
import { changeProfile, getProfile, type Database } from "@huygen/domain";
import { createRouter } from "../router";
import { invalidInput, json, unauthenticated } from "../schemas";

const Profile = z
  .object({
    name: z.string().openapi({ description: "Empty until the user gives a name", example: "Ada Lovelace" }),
    email: z.email().openapi({ example: "ada@example.com" }),
  })
  .openapi("Profile");

const ProfileChange = z.object({ name: z.string().openapi({ example: "Ada Lovelace" }) }).openapi("ProfileChange");

const show = createRoute({
  method: "get",
  path: "/v1/profile",
  summary: "Show the profile of the signed in user",
  responses: { 200: { description: "The profile", content: json(Profile) }, ...unauthenticated },
});

const change = createRoute({
  method: "put",
  path: "/v1/profile",
  summary: "Change the name of the signed in user",
  request: { body: { content: json(ProfileChange), required: true } },
  responses: { 200: { description: "The changed profile", content: json(Profile) }, ...invalidInput, ...unauthenticated },
});

export function profileRoutes(database: Database) {
  return createRouter()
    .openapi(show, async (c) => c.json(await getProfile(database, c.get("actor")), 200))
    .openapi(change, async (c) => c.json(await changeProfile(database, c.get("actor"), c.req.valid("json")), 200));
}
