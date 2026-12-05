import { randomUUID } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";

const password = "correct horse battery";

async function fillCredentials(page: Page, email: string) {
  await page.getByLabel("Email address").fill(email);
  await page.getByLabel("Password").fill(password);
}

test("a visitor signs up, signs out and signs in again", async ({ page }) => {
  const email = `${randomUUID()}@example.com`;

  await page.goto("/");
  await expect(page).toHaveURL(/\/sign-in$/);

  await page.getByRole("link", { name: "Sign up" }).click();
  await expect(page.getByRole("heading", { name: "Create your workspace" })).toBeVisible();
  await fillCredentials(page, email);
  await page.getByRole("button", { name: "Sign up" }).click();

  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByText(`Signed in as ${email}`)).toBeVisible();
  await expect(page.getByText(/The database answered at \d{2}:\d{2}:\d{2} UTC/)).toBeVisible();

  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page).toHaveURL(/\/sign-in$/);
  await page.goto("/");
  await expect(page).toHaveURL(/\/sign-in$/);

  await fillCredentials(page, email);
  await page.getByRole("button", { name: "Sign in" }).click();

  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByText(`Signed in as ${email}`)).toBeVisible();
});

test("an unknown account is refused with a message", async ({ page }) => {
  await page.goto("/sign-in");
  await fillCredentials(page, `${randomUUID()}@example.com`);
  await page.getByRole("button", { name: "Sign in" }).click();

  await expect(page.getByRole("alert").filter({ hasText: "The email address or password is wrong." })).toBeVisible();
  await expect(page).toHaveURL(/\/sign-in$/);
});

test("an email address that already has an account is refused next to that field", async ({ page }) => {
  const email = `${randomUUID()}@example.com`;
  await page.goto("/sign-up");
  await fillCredentials(page, email);
  await page.getByRole("button", { name: "Sign up" }).click();
  await expect(page).toHaveURL(/\/$/);
  await page.context().clearCookies();

  await page.goto("/sign-up");
  await fillCredentials(page, email);
  await page.getByRole("button", { name: "Sign up" }).click();

  await expect(page.getByLabel("Email address")).toHaveAccessibleDescription(
    "An account with this email address already exists.",
  );
});
