import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import { emailsTo } from "./fake-email-outbox";
import { confirmationLinkSentTo, fillSignUp, password } from "./steps";

const notConfirmed = "Confirm your email address before you sign in: follow the link in the email we sent you, or send the link again.";

test("under open a new account confirms its address through the emailed link and lands in its workspace", async ({ page }) => {
  const email = `${randomUUID()}@example.com`;
  await fillSignUp(page, email);

  const link = await confirmationLinkSentTo(email);
  const [sent] = await emailsTo(email);
  expect(sent!.raw).toMatch(/^From: Huygen <invoices@huygen\.example>/m);
  expect(sent!.raw).toMatch(/^Subject: Confirm your email address for Huygen/m);

  await page.goto(link);
  await expect(page).toHaveURL("/time");
  await expect(page.getByText(`Signed in as ${email}`)).toBeVisible();

  await page.context().clearCookies();
  await page.goto(link);
  await expect(
    page.getByRole("alert").filter({ hasText: "This link to confirm your email address has expired or has already been used." }),
  ).toBeVisible();
});

test("signing in before confirming is refused, and the link can be sent again", async ({ page }) => {
  const email = `${randomUUID()}@example.com`;
  await fillSignUp(page, email);

  await page.goto("/sign-in");
  await page.getByLabel("Email address").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("alert").filter({ hasText: notConfirmed })).toBeVisible();
  await expect(page).toHaveURL(/\/sign-in$/);

  await page.getByRole("button", { name: "Send the link again" }).click();
  await expect(
    page.getByText("If an account with this email address still needs confirming, we sent it a new link. The link works for 24 hours."),
  ).toBeVisible();
  await expect.poll(async () => (await emailsTo(email)).length).toBe(2);

  await page.goto(await confirmationLinkSentTo(email));
  await expect(page).toHaveURL("/time");
  await expect(page.getByText(`Signed in as ${email}`)).toBeVisible();
});
