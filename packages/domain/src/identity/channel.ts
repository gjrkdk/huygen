import type { Actor } from "./identity";

export function appOf({ channel }: Pick<Actor, "channel">) {
  return channel?.source === "mcp" ? channel.app : null;
}
