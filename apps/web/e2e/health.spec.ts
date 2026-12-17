import { expect, test } from "@playwright/test";

test("the running app answers /health without a session", async ({ request }) => {
  const response = await request.get("/health", { maxRedirects: 0 });

  expect(response.status()).toBe(200);
  expect(await response.json()).toEqual({ status: "ok", database: "up" });
});
