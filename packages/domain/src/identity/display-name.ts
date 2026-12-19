import { sql, users } from "@huygen/db";

export const deletedUserName = "Deleted user";

export const displayName = sql<string>`case when ${users.deletedAt} is not null then ${deletedUserName} else coalesce(nullif(btrim(${users.name}), ''), ${users.email}) end`;
