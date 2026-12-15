import {
  confirmationMinutesValid,
  deleteConfirmedTimeEntry,
  previewTimeEntryDeletion,
  type Actor,
  type ConfirmationCode,
  type Database,
} from "@huygen/domain";
import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import { toolResult } from "./mcp-result";
import { whatAndWhen } from "./mcp-writing";
import { TimeEntry } from "./schemas";

type ShownEntry = z.infer<typeof TimeEntry>;

export const confirming = { destructiveHint: true, readOnlyHint: false };

export const confirmationCode = z
  .string()
  .optional()
  .describe("The confirmation code a call without it returned; leave it out to get a preview and a code, which changes nothing");

export const IssuedConfirmation = z.object({
  code: z.string().describe("The code that confirms this one preview"),
  expiresAt: z.string().describe(`When the code expires, ${confirmationMinutesValid} minutes after the preview`),
});

const DeletedTimeEntry = z.object({
  deleted: z.boolean().describe("Whether the time entry is deleted; false for a preview"),
  timeEntry: TimeEntry,
  confirmation: IssuedConfirmation.optional().describe("The code to confirm the deletion with; only in a preview"),
});

function entryText(entry: ShownEntry) {
  return entry.note ? `${whatAndWhen(entry)}, note "${entry.note}"` : whatAndWhen(entry);
}

function confirmText(tool: string, { code }: ConfirmationCode) {
  return `Nothing has been deleted yet. To delete it, ask the user and call ${tool} again with the confirmation code ${code} within ${confirmationMinutesValid} minutes.`;
}

export function registerConfirmingTools(server: McpServer, database: Database, actor: Actor) {
  server.registerTool(
    "delete_time_entry",
    {
      title: "Delete a time entry",
      description:
        `Deletes a time entry of the user, in two steps because it cannot be undone. Called without a confirmation code it changes nothing and returns a preview of the entry with a code. Called again with that code within ${confirmationMinutesValid} minutes it deletes the entry. A code works once, for this one entry, and is refused when the entry changed after the preview. A time entry on an invoice can no longer be deleted.`,
      inputSchema: z.object({ timeEntryId: z.string().describe("The time entry to delete"), confirmationCode }),
      outputSchema: DeletedTimeEntry,
      annotations: confirming,
    },
    ({ timeEntryId, confirmationCode }) =>
      confirmationCode === undefined
        ? toolResult(
            async () => ({ deleted: false, ...(await previewTimeEntryDeletion(database, actor, timeEntryId)) }),
            ({ timeEntry, confirmation }) =>
              `Deleting this time entry cannot be undone: ${entryText(timeEntry)}. ${confirmText("delete_time_entry", confirmation)}`,
          )
        : toolResult(
            async () => ({ deleted: true, timeEntry: await deleteConfirmedTimeEntry(database, actor, timeEntryId, confirmationCode) }),
            ({ timeEntry }) => `Deleted the time entry of ${entryText(timeEntry)}.`,
          ),
  );
}
