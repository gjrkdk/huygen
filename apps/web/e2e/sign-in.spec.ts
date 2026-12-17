import { randomUUID } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";

const password = "correct horse battery";

async function fillCredentials(page: Page, email: string) {
  await page.getByLabel("Email address").fill(email);
  await page.getByLabel("Password").fill(password);
}

async function signUpAndSignOut(page: Page) {
  const email = `${randomUUID()}@example.com`;
  await page.goto("/sign-up");
  await expect(page.getByRole("heading", { name: "Create your workspace" })).toBeVisible();
  await page.getByLabel("Your name").fill("Ada Lovelace");
  await fillCredentials(page, email);
  await page.getByRole("button", { name: "Sign up" }).click();
  await expect(page.getByText(`Signed in as ${email}`)).toBeVisible();
  await page.context().clearCookies();
  return email;
}

test("a visitor signs up, signs out and signs in again", async ({ page }) => {
  const email = `${randomUUID()}@example.com`;

  await page.goto("/");
  await expect(page).toHaveURL(/\/sign-in(\?next=.*)?$/);

  await page.getByRole("link", { name: "Sign up" }).click();
  await expect(page.getByRole("heading", { name: "Create your workspace" })).toBeVisible();
  await page.getByLabel("Your name").fill("Ada Lovelace");
  await fillCredentials(page, email);
  await page.getByRole("button", { name: "Sign up" }).click();

  await expect(page).toHaveURL("/time");
  await expect(page.getByText(`Signed in as ${email}`)).toBeVisible();

  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page).toHaveURL(/\/sign-in$/);
  await page.goto("/time");
  await expect(page).toHaveURL(/\/sign-in\?next=%2Ftime$/);

  await fillCredentials(page, email);
  await page.getByRole("button", { name: "Sign in" }).click();

  await expect(page).toHaveURL("/time");
  await expect(page.getByText(`Signed in as ${email}`)).toBeVisible();
});

test("an unknown account is refused with a message", async ({ page }) => {
  await page.goto("/sign-in");
  await expect(page.getByRole("heading", { name: "Sign in to Huygen" })).toBeVisible();
  await fillCredentials(page, `${randomUUID()}@example.com`);
  await page.getByRole("button", { name: "Sign in" }).click();

  await expect(page.getByRole("alert").filter({ hasText: "The email address or password is wrong." })).toBeVisible();
  await expect(page).toHaveURL(/\/sign-in$/);
});

test("an email address that already has an account is refused next to that field", async ({ page }) => {
  const email = `${randomUUID()}@example.com`;
  await page.goto("/sign-up");
  await expect(page.getByRole("heading", { name: "Create your workspace" })).toBeVisible();
  await page.getByLabel("Your name").fill("Ada Lovelace");
  await fillCredentials(page, email);
  await page.getByRole("button", { name: "Sign up" }).click();
  await expect(page).toHaveURL("/time");
  await page.context().clearCookies();

  await page.goto("/sign-up");
  await expect(page.getByRole("heading", { name: "Create your workspace" })).toBeVisible();
  await page.getByLabel("Your name").fill("Ada Lovelace");
  await fillCredentials(page, email);
  await page.getByRole("button", { name: "Sign up" }).click();

  await expect(page.getByLabel("Email address")).toHaveAccessibleDescription(
    "An account with this email address already exists.",
  );
});

test("signing in returns to the page that was asked for, with its query string", async ({ page }) => {
  const email = await signUpAndSignOut(page);

  await page.goto("/invoices?client=acme&period=2026-11");
  await expect(page).toHaveURL(/\/sign-in\?next=/);
  await expect(page.getByRole("heading", { name: "Sign in to Huygen" })).toBeVisible();
  await fillCredentials(page, email);
  await page.getByRole("button", { name: "Sign in" }).click();

  await expect(page).toHaveURL(/\/invoices\?client=acme&period=2026-11&today=\d{4}-\d{2}-\d{2}$/);
  await expect(page.getByRole("heading", { name: "Invoices" })).toBeVisible();
});

for (const foreign of ["https://example.org/time", "//example.org/time", "/\\example.org/time", "/.//example.org/time", "javascript:alert(1)"]) {
  test(`signing in refuses to return to ${foreign} and goes to Time`, async ({ page }) => {
    const email = await signUpAndSignOut(page);

    await page.goto(`/sign-in?${new URLSearchParams({ next: foreign })}`);
    await expect(page.getByRole("heading", { name: "Sign in to Huygen" })).toBeVisible();
    await fillCredentials(page, email);
    await page.getByRole("button", { name: "Sign in" }).click();

    await expect(page).toHaveURL("/time");
    await expect(page.getByText(`Signed in as ${email}`)).toBeVisible();
  });
}

test("signing up returns to the page that was asked for", async ({ page }) => {
  await page.goto("/projects?client=acme");
  await expect(page).toHaveURL(/\/sign-in\?next=/);

  await page.getByRole("link", { name: "Sign up" }).click();
  await expect(page).toHaveURL(/\/sign-up\?next=%2Fprojects%3Fclient%3Dacme$/);
  await expect(page.getByRole("heading", { name: "Create your workspace" })).toBeVisible();
  await page.getByLabel("Your name").fill("Ada Lovelace");
  await fillCredentials(page, `${randomUUID()}@example.com`);
  await page.getByRole("button", { name: "Sign up" }).click();

  await expect(page).toHaveURL(/\/projects\?client=acme$/);
  await expect(page.getByRole("heading", { name: "Projects" })).toBeVisible();
});

test("the start page sends a signed-in user to Time", async ({ page }) => {
  await page.goto("/sign-up");
  await expect(page.getByRole("heading", { name: "Create your workspace" })).toBeVisible();
  await page.getByLabel("Your name").fill("Ada Lovelace");
  await fillCredentials(page, `${randomUUID()}@example.com`);
  await page.getByRole("button", { name: "Sign up" }).click();
  await expect(page).toHaveURL("/time");

  await page.goto("/");

  await expect(page).toHaveURL("/time");
  await expect(page.getByText(/The database answered/)).toHaveCount(0);
});
