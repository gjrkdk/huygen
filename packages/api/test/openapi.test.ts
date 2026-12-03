import { readFile } from "node:fs/promises";
import { expect, it } from "vitest";
import { openApiDocument, openApiPath } from "../src/openapi";

it("has a committed OpenAPI document that matches the code; run `pnpm openapi` to update it", async () => {
  const committed = JSON.parse(await readFile(openApiPath, "utf8"));

  expect(committed).toEqual(openApiDocument());
});
