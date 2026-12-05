import { readFile } from "node:fs/promises";
import { expect, it } from "vitest";
import { openApiDocument, openApiPath } from "../src/openapi";

it("has a committed OpenAPI document that matches the code; run `pnpm openapi` to update it", async () => {
  const committed = JSON.parse(await readFile(openApiPath, "utf8"));

  expect(committed).toEqual(openApiDocument());
});

it("describes invalid input once and refers to it from every operation that takes a request body", () => {
  const document = openApiDocument();
  const operations = Object.values(document.paths ?? {}).flatMap((path) =>
    Object.values(path as Record<string, { requestBody?: unknown; responses: Record<string, unknown> }>),
  );

  expect(document.components?.responses?.InvalidInput).toMatchObject({
    content: { "application/json": { schema: { $ref: "#/components/schemas/InvalidInput" } } },
  });
  for (const operation of operations.filter(({ requestBody }) => requestBody)) {
    expect(operation.responses["422"]).toEqual({ $ref: "#/components/responses/InvalidInput" });
  }
  for (const operation of operations) {
    expect(operation.responses).not.toHaveProperty("400");
  }
});
