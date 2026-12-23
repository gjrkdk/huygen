import { agentEvents, and, asMemberUser, eq, gte, inArray, lt, machines, type Database } from "@huygen/db";
import type { ActivityMoment } from "../activity/activity-source";
import type { TimeRange } from "../suggestion";

export function typedPromptsOf(database: Database, userId: string, { from, to }: TimeRange): Promise<ActivityMoment[] | null> {
  return asMemberUser(database, userId, async (transaction) => {
    const typedOn = await transaction
      .select({ id: machines.id })
      .from(machines)
      .where(and(eq(machines.userId, userId), eq(machines.typesPrompts, true)));
    if (typedOn.length === 0) return null;
    const prompts = await transaction
      .select()
      .from(agentEvents)
      .where(
        and(
          eq(agentEvents.userId, userId),
          inArray(
            agentEvents.machineId,
            typedOn.map(({ id }) => id),
          ),
          eq(agentEvents.kind, "prompt"),
          gte(agentEvents.occurredAt, from),
          lt(agentEvents.occurredAt, to),
        ),
      );
    return prompts.map(({ machineId, agent, sessionId, reportedAt, occurredAt, placeKind, placeId, placeName, branch }) => ({
      id: JSON.stringify([machineId, agent, sessionId, reportedAt]),
      source: "agent",
      agent,
      kind: "prompt",
      at: occurredAt,
      places: [{ kind: placeKind, id: placeId, name: placeName }],
      title: branch,
      url: null,
      madeWithAgent: false,
    }));
  });
}
