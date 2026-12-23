import { and, eq, type agentEvents, type agentSessionBookings } from "@huygen/db";
import { isUuid } from "../project";

export interface SessionKey {
  machineId: string;
  agent: string;
  sessionId: string;
}

export class AgentSessionNotFound extends Error {
  constructor() {
    super("You have no such agent session.");
  }
}

export function idOf({ machineId, agent, sessionId }: SessionKey) {
  return Buffer.from(JSON.stringify([machineId, agent, sessionId])).toString("base64url");
}

function parsedJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

export function sessionKeyOf(id: string): SessionKey {
  const parts = parsedJson(Buffer.from(id, "base64url").toString());
  if (!Array.isArray(parts) || parts.length !== 3 || !parts.every((part) => typeof part === "string" && !part.includes("\0"))) throw new AgentSessionNotFound();
  const [machineId, agent, sessionId] = parts as [string, string, string];
  if (!isUuid(machineId)) throw new AgentSessionNotFound();
  return { machineId, agent, sessionId };
}

export function ofSession(table: typeof agentEvents | typeof agentSessionBookings, userId: string, id: string) {
  const { machineId, agent, sessionId } = sessionKeyOf(id);
  return and(eq(table.userId, userId), eq(table.machineId, machineId), eq(table.agent, agent), eq(table.sessionId, sessionId))!;
}
