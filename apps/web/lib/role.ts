import "server-only";
import { serverClient } from "./api";

export async function managesTheWorkspace() {
  const response = await (await serverClient()).v1.session.$get();
  if (!response.ok) return false;
  const { role } = await response.json();
  return role === "owner" || role === "admin";
}
