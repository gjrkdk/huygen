import { hc, type ClientRequestOptions } from "hono/client";
import type { Api } from "./index";

export function createClient(baseUrl: string, options?: ClientRequestOptions) {
  return hc<Api>(baseUrl, options);
}
