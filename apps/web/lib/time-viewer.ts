import "server-only";
import { serverClient } from "./api";

export interface Person {
  id: string;
  name: string;
}

export interface TimeViewer {
  userId: string;
  people: Person[] | null;
}

export async function timeViewer(): Promise<TimeViewer | null> {
  const api = await serverClient();
  const sessionResponse = await api.v1.session.$get();
  if (!sessionResponse.ok) return null;
  const { user, role } = await sessionResponse.json();
  if (role === "member") return { userId: user.id, people: null };
  const teamResponse = await api.v1.team.$get();
  if (!teamResponse.ok) return null;
  const { members } = await teamResponse.json();
  if (members.length < 2) return { userId: user.id, people: null };
  return { userId: user.id, people: members.map(({ userId, name, email }) => ({ id: userId, name: name || email })) };
}

export function chosenPerson(viewer: TimeViewer, requested: string | undefined) {
  return viewer.people?.some(({ id }) => id === requested) ? requested : undefined;
}
