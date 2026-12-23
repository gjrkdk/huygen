import { inWorkspace, timeEntries, type Database, type Transaction } from "@huygen/db";
import { recordAudit } from "../audit/record-audit";
import type { Actor } from "../identity/identity";
import {
  auditValuesOf,
  personToLogFor,
  projectAndRate,
  rejectUnavailableTask,
  shownEntryInReach,
  sourceColumnsOf,
  validatedDetails,
  type NewTimeEntry,
} from "./time-entry";

export interface SuggestionOrigin {
  source: "calendar" | "activity" | "agent" | "channel";
  startsAt: Date | null;
  endsAt: Date | null;
}

function originColumnsOf(actor: Actor, origin: SuggestionOrigin | undefined) {
  if (!origin) return sourceColumnsOf(actor);
  const { source, ...times } = origin;
  return { ...times, ...(source === "channel" ? sourceColumnsOf(actor) : { source, sourceApp: null }) };
}

export async function addTimeEntryIn(transaction: Transaction, actor: Actor, input: NewTimeEntry, origin?: SuggestionOrigin) {
  const details = validatedDetails(input);
  const userId = await personToLogFor(transaction, actor, input);
  const projectWithRate = await projectAndRate(transaction, actor.workspaceId, { ...details, userId });
  await rejectUnavailableTask(transaction, actor.workspaceId, details);
  const [added] = await transaction
    .insert(timeEntries)
    .values({ workspaceId: actor.workspaceId, userId, ...details, ...projectWithRate, ...originColumnsOf(actor, origin) })
    .returning();
  await recordAudit(transaction, actor, {
    action: "time_entry.added",
    subjectId: added!.id,
    before: null,
    after: auditValuesOf(added!),
  });
  return shownEntryInReach(transaction, actor, added!.id);
}

export async function addTimeEntry(database: Database, actor: Actor, input: NewTimeEntry) {
  return inWorkspace(database, actor.workspaceId, (transaction) => addTimeEntryIn(transaction, actor, input));
}
