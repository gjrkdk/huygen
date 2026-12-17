import { getStatus, type Database } from "@huygen/domain";
import { createRouter } from "../router";

export function healthRoutes(database: Database) {
  return createRouter().get("/health", async (c) => {
    try {
      await getStatus(database);
      return c.json({ status: "ok", database: "up" }, 200);
    } catch {
      return c.json({ status: "unavailable", database: "down" }, 503);
    }
  });
}
