import "server-only";
import { serverClient } from "./api";

export async function managesTheWorkspace() {
  const response = await (await serverClient()).v1.session.$get();
  return response.ok && (await response.json()).role !== "member";
}
