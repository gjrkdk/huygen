import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import { password } from "./steps";

test.use({ extraHTTPHeaders: { "x-forwarded-for": "203.0.113.77" } });

test("the sign up page says to try again later once an address has signed up five times in an hour", async ({ page, request }) => {
  for (let attempt = 1; attempt <= 5; attempt++) {
    const response = await request.post("/v1/sign-up", { data: { name: "Ada Lovelace", email: `${randomUUID()}@example.com`, password } });
    expect(response.status()).toBe(202);
  }

  await page.goto("/sign-up");
  await page.getByLabel("Your name").fill("Ada Lovelace");
  await page.getByLabel("Email address").fill(`${randomUUID()}@example.com`);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign up" }).click();

  await expect(page.getByText("Too many sign up attempts from this address. Try again later.")).toBeVisible();
  await expect(page).toHaveURL(/\/sign-up/);
});
