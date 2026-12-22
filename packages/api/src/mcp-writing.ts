import { addProject, addTimeEntry, changeTimeEntry, taxTreatments, type Actor, type CheckVat, type Database } from "@huygen/domain";
import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import { formatDate, formatMinutes, formatMoney } from "./format";
import { toolResult } from "./mcp-result";
import { addedClient, NewClient, SavedClient } from "./routes/clients";
import { NewProject, Project } from "./routes/projects";
import { TimeEntry } from "./schemas";

type LoggedEntry = z.infer<typeof TimeEntry>;

const FixedTaxTreatmentInput = z
  .object({
    kind: z.enum(taxTreatments),
    reason: z.string().optional().describe("Needed for exempt: why the invoice is exempt, as it goes on the invoice after the exempt prefix of the invoice language, such as \"Exempt from VAT: \". Ignored for the other treatments"),
  })
  .describe(
    "A tax treatment that wins over the suggested one; leave it out or null to follow the suggestion. Open drafts of the client follow a change; finalised invoices keep theirs",
  );

const NewClientInput = NewClient.omit({ fixedTaxTreatment: true }).extend({
  fixedTaxTreatment: FixedTaxTreatmentInput.nullable().optional(),
});

function fixedTreatmentOf(input: z.infer<typeof FixedTaxTreatmentInput> | null | undefined) {
  if (!input) return input;
  return input.kind === "exempt" ? { kind: input.kind, reason: input.reason ?? "" } : { kind: input.kind };
}

export function whatAndWhen(entry: LoggedEntry) {
  const time = entry.durationMinutes === null ? "a running timer" : formatMinutes(entry.durationMinutes);
  return `${time} on ${entry.project.name} (${entry.project.client.name}) on ${formatDate(entry.date)}`;
}

export function approvedText(entry: LoggedEntry) {
  return `Approved the suggestion: logged ${whatAndWhen(entry)}.`;
}

export const ignoredText = "Ignored the suggestion; it is not suggested again.";

function loggedTextFor(actor: Actor) {
  return (entry: LoggedEntry) => `Logged ${whatAndWhen(entry)}${entry.person.id === actor.userId ? "" : ` for ${entry.person.name}`}.`;
}

function changedText(entry: LoggedEntry) {
  return `Changed the time entry to ${whatAndWhen(entry)}.`;
}

const timeEntryFields = {
  projectId: z.string().describe("The project, as list_projects gives it"),
  taskId: z.string().optional().describe("A task available on the project, as list_projects gives it; leave it out for no task"),
  date: z.string().describe("The day the time was worked, as YYYY-MM-DD"),
  duration: z
    .string()
    .optional()
    .describe("Hours and minutes such as 1:30, or decimal hours such as 1.5; more than zero, at most 24 hours. Give this or a start and an end"),
  start: z.string().optional().describe("When the work started on the date, as HH:MM in 24 hours, such as 09:00; give it with an end instead of a duration"),
  end: z.string().optional().describe("When the work ended on the same date, as HH:MM in 24 hours, such as 10:30; later than the start"),
  note: z.string().optional().describe("What the time was spent on"),
};

export function registerWritingTools(server: McpServer, database: Database, actor: Actor, checkVat: CheckVat, billing: boolean) {
  server.registerTool(
    "log_time",
    {
      title: "Log time",
      description:
        "Logs time on a project for a day, with a duration or a start and an end, a note and optionally a task. The entry keeps the hourly rate the project has on that day. The time is the user's own, unless the owner or an admin names another member of the workspace; the entry is then that member's.",
      inputSchema: z.object({
        ...timeEntryFields,
        personId: z
          .string()
          .optional()
          .describe("Log the time for this member, by the user id list_team gives; leave it out for the user's own time. Only the owner and admins can name someone else"),
      }),
      outputSchema: TimeEntry,
    },
    (details) => toolResult(() => addTimeEntry(database, actor, details), loggedTextFor(actor)),
  );

  server.registerTool(
    "update_time_entry",
    {
      title: "Change a time entry",
      description:
        "Changes a time entry of the user, or for the owner and admins of anyone in the workspace, which stays with its person: its project, task, date, duration or start and end, and note. Give every field as it should be; a task or note left out is removed. A time entry on an invoice can no longer be changed. With another project or date the entry takes the hourly rate the project has on that day.",
      inputSchema: z.object({ timeEntryId: z.string().describe("The time entry to change"), ...timeEntryFields }),
      outputSchema: TimeEntry,
    },
    ({ timeEntryId, ...details }) => toolResult(() => changeTimeEntry(database, actor, timeEntryId, details), changedText),
  );

  server.registerTool(
    "create_client",
    {
      title: "Create a client",
      description:
        "Adds a client to the workspace with the same details and checks as the app: a name, an address with a two-letter ISO country code, and optionally a VAT number (checked in VIES for another EU country), a payment term in days, a fixed tax treatment, a fixed Peppol identifier, a buyer reference, the invoice language and currency, the invoice email addresses and whether emails carry the e-invoice.",
      inputSchema: NewClientInput,
      outputSchema: SavedClient,
    },
    ({ fixedTaxTreatment, ...details }) =>
      toolResult(
        () => addedClient(database, actor, { ...details, fixedTaxTreatment: fixedTreatmentOf(fixedTaxTreatment) }, checkVat, billing),
        (client) => `Added the client ${client.name}.`,
      ),
  );

  server.registerTool(
    "create_project",
    {
      title: "Create a project",
      description:
        "Adds a project for a client of the workspace with a name and an hourly rate. The rate is an amount in the smallest unit of the client's currency, such as cents, and becomes the project's first rate from today.",
      inputSchema: NewProject.omit({ startsOn: true }),
      outputSchema: Project,
    },
    (details) =>
      toolResult(
        () => addProject(database, actor, details),
        (project) => `Added the project ${project.name} for ${project.client.name} at ${formatMoney(project.hourlyRate)} per hour.`,
      ),
  );
}
