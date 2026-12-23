import { createRoute, z } from "@hono/zod-openapi";
import { addCalendarLink, listCalendarLinks, removeCalendarLink, type CalendarLinkSource, type Database, type KeptCalendarLinks, type CalendarLink as StoredCalendarLink } from "@huygen/domain";
import { rateLimit } from "../rate-limit";
import { createRouter } from "../router";
import { invalidInput, json, Problem, unauthenticated } from "../schemas";

const attemptsPerHour = 20;

const hourInMilliseconds = 60 * 60 * 1000;

const CalendarLink = z
  .object({
    id: z.uuid(),
    name: z.string().openapi({ description: "The calendar's own name, or the host when it has none", example: "Work" }),
    host: z.string().openapi({ description: "The host of the address", example: "p01-caldav.icloud.com" }),
    lastCharacters: z.string().openapi({ description: "The last 4 characters of the address. No answer gives the whole address", example: "9xQz" }),
    addedAt: z.iso.datetime(),
    stoppedWorkingAt: z.iso.datetime().nullable().openapi({
      description:
        "Since when the link gives no calendar, because the calendar is no longer shared at it; null while it works. Reading it for the suggestions finds this out, and a later read that gives the calendar makes it null again",
    }),
  })
  .openapi("CalendarLink");

const CalendarLinkAddress = z
  .object({
    address: z.string({ error: "Paste the link of a calendar." }).openapi({
      description: "The link as the calendar service gives it, starting with https:// or webcal://. Anyone who has it can read that calendar",
      example: "webcal://calendar.example/work.ics",
    }),
  })
  .openapi("CalendarLinkAddress");

const list = createRoute({
  method: "get",
  path: "/v1/profile/calendar-links",
  summary: "List the calendar links of the signed in user",
  description: "Calendar links belong to the user, not to a workspace: nobody else sees them, the owner and admins included.",
  responses: {
    200: {
      description: "The calendar links, the one added first comes first",
      content: json(z.object({ links: z.array(CalendarLink) }).openapi("CalendarLinks")),
    },
    ...unauthenticated,
  },
});

const add = createRoute({
  method: "post",
  path: "/v1/profile/calendar-links",
  summary: "Add a calendar link",
  description:
    "Reads the link once and takes the calendar's name from it. A user has at most 5 links. A link that is refused answers 422, with a message for the address and the reason: the address is not allowed, the calendar could not be reached or is not shared, the answer is not a calendar or is too large, the user has 5 links, or the user added this address before.",
  request: { body: { content: json(CalendarLinkAddress), required: true } },
  responses: {
    201: { description: "The calendar link", content: json(CalendarLink) },
    ...invalidInput,
    ...unauthenticated,
    429: { description: `The user tried this more than ${attemptsPerHour} times within an hour; Retry-After says in how many seconds to try again`, content: json(Problem) },
  },
});

const remove = createRoute({
  method: "delete",
  path: "/v1/profile/calendar-links/{id}",
  summary: "Remove a calendar link",
  description: "Deletes the link. Which events the user approved or ignored, and the projects remembered for them, are kept.",
  request: { params: z.object({ id: z.string().openapi({ format: "uuid" }) }) },
  responses: {
    204: { description: "The calendar link is removed" },
    404: { description: "The user has no such calendar link", content: json(Problem) },
    ...unauthenticated,
  },
});

function representation({ addedAt, stoppedWorkingAt, ...link }: StoredCalendarLink) {
  return { ...link, addedAt: addedAt.toISOString(), stoppedWorkingAt: stoppedWorkingAt?.toISOString() ?? null };
}

export function calendarLinkRoutes(database: Database, source: CalendarLinkSource, kept: KeptCalendarLinks) {
  const secondsToWait = rateLimit({ attempts: attemptsPerHour, windowMilliseconds: hourInMilliseconds });

  return createRouter()
    .openapi(list, async (c) => c.json({ links: (await listCalendarLinks(database, c.get("actor"))).map(representation) }, 200))
    .openapi(add, async (c) => {
      const actor = c.get("actor");
      const retryAfter = secondsToWait(actor.userId);
      if (retryAfter !== null) {
        return c.json({ error: "You tried to add a calendar link too often. Try again later." }, 429, { "retry-after": String(retryAfter) });
      }
      return c.json(representation(await addCalendarLink(database, actor, source, c.req.valid("json").address)), 201);
    })
    .openapi(remove, async (c) => {
      await removeCalendarLink(database, c.get("actor"), kept, c.req.valid("param").id);
      return c.body(null, 204);
    });
}
