import { sql, users } from "@huygen/db";

export const displayName = sql<string>`coalesce(nullif(btrim(${users.name}), ''), ${users.email})`;
