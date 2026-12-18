import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";

test("without an email transport the sign in page has no link to reset a password, and resetting is refused", async ({ page, request }) => {
  await page.goto("/sign-in");
  await expect(page.getByRole("heading", { name: "Sign in to Huygen" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Forgot your password?" })).toHaveCount(0);

  expect((await page.goto("/forgot-password"))?.status()).toBe(404);
  expect((await page.goto("/reset-password/any-token"))?.status()).toBe(404);
  const newPassword = await request.post("/v1/password-reset/any-token", { data: { password: "a brand new password" } });
  expect(newPassword.status()).toBe(404);
  const refused = await request.post("/v1/password-reset", { data: { email: `${randomUUID()}@example.com` } });
  expect(refused.status()).toBe(404);
  expect(await refused.json()).toEqual({ error: "Password reset is not set up on this server." });
});
