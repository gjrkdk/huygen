import { randomUUID } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import { emailsTo } from "./fake-email-outbox";
import { confirmationLinkSentTo, fillSignUp, followConfirmationLink, password } from "./steps";

const notConfirmed = "Confirm your email address before you sign in: follow the link in the email we sent you, or send the link again.";

async function signIn(page: Page, email: string) {
  await page.goto("/sign-in");
  await page.getByLabel("Email address").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
}

test("under open a new account confirms its address through the emailed link and lands in its workspace", async ({ page }) => {
  const email = `${randomUUID()}@example.com`;
  await fillSignUp(page, email);

  const [sent] = await emailsTo(email);
  expect(sent!.raw).toMatch(/^From: Huygen <invoices@huygen\.example>/m);
  expect(sent!.raw).toMatch(/^Subject: Confirm your email address for Huygen/m);

  await followConfirmationLink(page, email);
  await expect(page).toHaveURL("/time");
  await expect(page.getByText(`Signed in as ${email}`)).toBeVisible();

  await page.context().clearCookies();
  await page.goto(await confirmationLinkSentTo(email));
  await page.getByRole("button", { name: "Confirm and sign in" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Your email address is already confirmed. Sign in to go to your workspace." })).toBeVisible();
  await page.getByRole("link", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/sign-in$/);
});

test("opening the link without pressing the button, as a mail scanner does, leaves the address unconfirmed", async ({ page, browser }) => {
  const email = `${randomUUID()}@example.com`;
  await fillSignUp(page, email);

  const scanner = await browser.newPage();
  await scanner.goto(await confirmationLinkSentTo(email));
  await expect(scanner.getByRole("button", { name: "Confirm and sign in" })).toBeVisible();
  await scanner.close();

  await signIn(page, email);
  await expect(page.getByRole("alert").filter({ hasText: notConfirmed })).toBeVisible();

  await followConfirmationLink(page, email);
  await expect(page).toHaveURL("/time");
});

test("signing in before confirming is refused, and the link can be sent again", async ({ page }) => {
  const email = `${randomUUID()}@example.com`;
  await fillSignUp(page, email);

  await signIn(page, email);
  await expect(page.getByRole("alert").filter({ hasText: notConfirmed })).toBeVisible();
  await expect(page).toHaveURL(/\/sign-in$/);

  await page.getByRole("button", { name: "Send the link again" }).click();
  await expect(
    page.getByText("If an account with this email address still needs confirming, we sent it a new link. The link works for 24 hours."),
  ).toBeVisible();
  await expect.poll(async () => (await emailsTo(email)).length).toBe(2);

  await followConfirmationLink(page, email);
  await expect(page).toHaveURL("/time");
  await expect(page.getByText(`Signed in as ${email}`)).toBeVisible();
});
