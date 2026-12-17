import { describe, expect, it } from "vitest";
import { createApi } from "../src/index";
import { api, get } from "./api";

describe("GET /health", () => {
  it("answers 200 with a working database, without a session", async () => {
    const response = await get("/health");

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ status: "ok", database: "up" });
  });

  it("answers 503 naming the database when it cannot be reached, without leaking details", async () => {
    const databaseUrl = "postgres://leaky-user:leaky-secret@localhost:1/leaky-database";
    const unreachable = createApi({ databaseUrl });

    const response = await unreachable.request("/health");

    expect(response.status).toBe(503);
    const text = await response.text();
    expect(JSON.parse(text)).toEqual({ status: "unavailable", database: "down" });
    for (const secret of ["leaky-user", "leaky-secret", "leaky-database", "localhost", "ECONNREFUSED"]) {
      expect(text).not.toContain(secret);
    }
  });

  it("is not under /v1 and not in the OpenAPI document", () => {
    const paths = Object.keys(api.getOpenAPI31Document({ openapi: "3.1.0", info: { title: "t", version: "1" } }).paths ?? {});

    expect(paths).not.toContain("/health");
  });
});
