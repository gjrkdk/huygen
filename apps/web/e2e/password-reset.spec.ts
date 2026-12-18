import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import { emailsTo } from "./fake-email-outbox";

const password = "correct horse battery";
const newPassword = "a brand new password";

test("a user who forgot their password gets a link by email, chooses a new password and signs in with it", async ({ page }) => {
  const email = `${randomUUID()}@example.com`;
  await page.goto("/sign-up");
  await page.getByLabel("Your name").fill("Ada Lovelace");
  await page.getByLabel("Email address").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign up" }).click();
  await expect(page).toHaveURL("/time");
  await page.context().clearCookies();

  await page.goto("/sign-in");
  await page.getByRole("link", { name: "Forgot your password?" }).click();
  await expect(page.getByRole("heading", { name: "Reset your password" })).toBeVisible();
  await page.getByLabel("Email address").fill(email);
  await page.getByRole("button", { name: "Send link" }).click();
  await expect(
    page.getByText("If an account uses this email address, we sent it a link to choose a new password. The link works for one hour."),
  ).toBeVisible();

  await expect.poll(async () => (await emailsTo(email)).length).toBe(1);
  const [sent] = await emailsTo(email);
  expect(sent!.raw).toMatch(/^From: Huygen <invoices@huygen\.example>/m);
  expect(sent!.raw).toMatch(/^Subject: Reset your Huygen password/m);
  const link = /http:\/\/localhost:\d+\/reset-password\/\w+/.exec(sent!.text)![0];

  await page.goto(link);
  await expect(page.getByRole("heading", { name: "Choose a new password" })).toBeVisible();
  await page.getByLabel("New password").fill(newPassword);
  await page.getByRole("button", { name: "Set the new password" }).click();
  await expect(page.getByText("Your new password is set. Sign in with it.")).toBeVisible();

  await page.getByRole("link", { name: "Sign in" }).click();
  await page.getByLabel("Email address").fill(email);
  await page.getByLabel("Password").fill(newPassword);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL("/time");
  await expect(page.getByText(`Signed in as ${email}`)).toBeVisible();

  await page.context().clearCookies();
  await page.goto(link);
  await page.getByLabel("New password").fill("yet another password");
  await page.getByRole("button", { name: "Set the new password" }).click();
  await expect(
    page.getByRole("alert").filter({ hasText: "This link to reset your password has expired or has already been used. Ask for a new link." }),
  ).toBeVisible();
});

test("an unknown address gets the same answer as a known one", async ({ page }) => {
  await page.goto("/forgot-password");
  await page.getByLabel("Email address").fill(`${randomUUID()}@example.com`);
  await page.getByRole("button", { name: "Send link" }).click();

  await expect(
    page.getByText("If an account uses this email address, we sent it a link to choose a new password. The link works for one hour."),
  ).toBeVisible();
});
