import type { Actor } from "./identity";

export function appOf({ channel }: Pick<Actor, "channel">) {
  return channel?.source === "mcp" ? channel.app : null;
}

export function sourceColumnsOf(actor: Pick<Actor, "channel">) {
  return { source: actor.channel?.source ?? "web", sourceApp: appOf(actor) };
}
