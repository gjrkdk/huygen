import { eq, users, type Database } from "@huygen/db";
import { validatedName, type Actor } from "./identity";

export interface Profile {
  name: string;
  email: string;
}

export interface ProfileChange {
  name: string;
}

const profileColumns = { name: users.name, email: users.email };

export async function getProfile(database: Database, actor: Actor): Promise<Profile> {
  const [profile] = await database.select(profileColumns).from(users).where(eq(users.id, actor.userId));
  return profile!;
}

export async function changeProfile(database: Database, actor: Actor, { name }: ProfileChange): Promise<Profile> {
  const [profile] = await database
    .update(users)
    .set({ name: validatedName(name) })
    .where(eq(users.id, actor.userId))
    .returning(profileColumns);
  return profile!;
}
