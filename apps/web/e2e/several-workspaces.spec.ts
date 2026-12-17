import { randomUUID } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import { emailsTo } from "./fake-email-outbox";
import { password, signUpWithProject } from "./steps";

async function signUp(page: Page, email: string) {
  await page.goto("/sign-up");
  await expect(page.getByRole("button", { name: "Sign up" })).toBeVisible();
  await page.getByLabel("Your name").fill("Ada Lovelace");
  await page.getByLabel("Email address").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign up" }).click();
  await expect(page).toHaveURL("/time");
}

async function invite(page: Page, email: string) {
  await page.goto("/settings/team");
  const form = page.getByRole("form", { name: "Invite a colleague" });
  await form.getByLabel("Email address").fill(email);
  await form.getByLabel("Role").selectOption("member");
  await form.getByRole("button", { name: "Send invitation" }).click();
  await expect(form.getByRole("status")).toHaveText(`Invitation sent to ${email}.`);
  await expect.poll(async () => (await emailsTo(email)).length).toBe(1);
  return /http:\/\/localhost:\d+\/invitations\/[\w-]+/.exec((await emailsTo(email))[0]!.text)![0];
}

test("a user joins a second workspace with their account, switches between them and creates a third", async ({ page, browser }) => {
  const userEmail = `${randomUUID()}@example.com`;
  const ownerEmail = `${randomUUID()}@example.com`;
  await signUpWithProject(page, userEmail);

  const owner = await (await browser.newContext()).newPage();
  await signUp(owner, ownerEmail);
  await owner.getByRole("banner").getByRole("link", { name: "New workspace" }).click();
  await owner.getByLabel("Company name").fill("Other Agency");
  await owner.getByRole("button", { name: "Create workspace" }).click();
  await expect(owner).toHaveURL("/settings");
  await expect(owner.getByRole("banner").getByLabel("Workspace").locator("option:checked")).toHaveText("Other Agency");
  const link = await invite(owner, userEmail);

  await page.goto(link);
  await expect(page.getByRole("heading", { name: "Join Other Agency" })).toBeVisible();
  await expect(page.getByText(`You are signed in as ${userEmail}`)).toBeVisible();
  await page.getByRole("button", { name: "Join the workspace" }).click();
  await expect(page).toHaveURL("/time");
  const switcher = page.getByRole("banner").getByLabel("Workspace");
  await expect(switcher.locator("option:checked")).toHaveText("Other Agency");
  await expect(switcher.locator("option")).toHaveText(["Other Agency", "Unnamed workspace"]);

  await page.getByRole("link", { name: "Clients" }).click();
  await expect(page.getByRole("heading", { name: "Clients", exact: true })).toBeVisible();
  await expect(page.getByRole("listitem").filter({ hasText: "Acme" })).toHaveCount(0);

  await switcher.selectOption({ label: "Unnamed workspace" });
  await expect(page).toHaveURL("/time");
  await expect(switcher.locator("option:checked")).toHaveText("Unnamed workspace");
  await page.getByRole("link", { name: "Clients" }).click();
  await expect(page.getByRole("listitem").filter({ hasText: "Acme" })).toBeVisible();

  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page).toHaveURL(/\/sign-in/);
  await page.getByLabel("Email address").fill(userEmail);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL("/time");
  await expect(switcher.locator("option:checked")).toHaveText("Unnamed workspace");

  await page.getByRole("banner").getByRole("link", { name: "New workspace" }).click();
  await page.getByRole("button", { name: "Create workspace" }).click();
  await expect(page.getByRole("main").getByRole("alert")).toHaveText("Enter a name for the workspace.");
  await page.getByLabel("Company name").fill("Side Project");
  await page.getByRole("button", { name: "Create workspace" }).click();
  await expect(page).toHaveURL("/settings");
  await expect(switcher.locator("option:checked")).toHaveText("Side Project");
  await expect(switcher.locator("option")).toHaveText(["Other Agency", "Side Project", "Unnamed workspace"]);
});

test("an invited person with an account signs in through the link and the workspace is added", async ({ page, browser }) => {
  const userEmail = `${randomUUID()}@example.com`;
  await signUp(page, userEmail);
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page).toHaveURL(/\/sign-in/);

  const owner = await (await browser.newContext()).newPage();
  await signUp(owner, `${randomUUID()}@example.com`);
  const link = await invite(owner, userEmail);

  await page.goto(link);
  await page.getByRole("link", { name: "Sign in to join" }).click();
  await expect(page.getByLabel("Email address")).toHaveValue(userEmail);
  await page.getByLabel("Password").fill("a wrong password");
  await page.getByRole("button", { name: "Sign in and join" }).click();
  await expect(page.getByRole("main").getByRole("alert")).toHaveText("The email address or password is wrong.");
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in and join" }).click();
  await expect(page).toHaveURL("/time");
  await expect(page.getByRole("banner").getByLabel("Workspace").locator("option")).toHaveCount(2);
});

test("a person signed in with another account signs out from the invitation and joins with the invited one", async ({ page, browser }) => {
  const invitedEmail = `${randomUUID()}@example.com`;
  await signUp(page, invitedEmail);
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page).toHaveURL(/\/sign-in/);
  await signUp(page, `${randomUUID()}@example.com`);

  const owner = await (await browser.newContext()).newPage();
  await signUp(owner, `${randomUUID()}@example.com`);
  const link = await invite(owner, invitedEmail);

  await page.goto(link);
  await expect(page.getByText(`This invitation is for ${invitedEmail}`)).toBeVisible();
  await expect(page.getByRole("button", { name: "Join the workspace" })).toHaveCount(0);
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page.getByLabel("Email address")).toHaveValue(invitedEmail);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in and join" }).click();
  await expect(page).toHaveURL("/time");
  await expect(page.getByRole("banner").getByLabel("Workspace").locator("option")).toHaveCount(2);
});
