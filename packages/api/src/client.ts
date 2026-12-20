import { hc, type ClientRequestOptions, type InferResponseType } from "hono/client";
import type { Api } from "./index";

export const clientHeader = "x-huygen-client";

export function createClient(baseUrl: string, options?: ClientRequestOptions) {
  return hc<Api>(baseUrl, options);
}

type Client = ReturnType<typeof createClient>;

export type InvoiceLine = InferResponseType<Client["v1"]["invoices"][":id"]["$get"], 200>["lines"][number];

export type WorkspacePlan = InferResponseType<Client["v1"]["workspace"]["plan"]["$get"], 200>;
