import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";
import { extractText, getDocumentProxy } from "unpdf";
import { emailsTo } from "./fake-email-outbox";
import { addTimeEntry, joined, password, signUpWithProject } from "./steps";

async function removeFromTeam(owner: Page, name: string) {
  await owner.goto("/settings/team");
  const item = owner.getByRole("region", { name: "Members" }).getByRole("listitem", { name });
  await item.getByRole("button", { name: "Remove" }).click();
  await item.getByRole("button", { name: `Remove ${name}` }).click();
  await expect(item).toHaveCount(0);
}

function linkIn(text: string) {
  return /http:\/\/localhost:\d+\/invitations\/[\w-]+/.exec(text)![0];
}

async function signIn(page: Page, email: string) {
  await page.goto("/sign-in");
  await page.getByLabel("Email address").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
}

test("the owner signs up with a name, which the team page, the time list, the person filter and the PDF show", async ({ page, browser }) => {
  const ownerEmail = `${randomUUID()}@example.com`;
  await signUpWithProject(page, ownerEmail);
  await joined(page, browser, "Grace Hopper", "member");

  await page.goto("/settings/team");
  await expect(page.getByRole("region", { name: "Members" }).getByRole("listitem", { name: "Ada Lovelace" })).toContainText("Owner");

  await page.goto("/time");
  await addTimeEntry(page, "2026-11-02", "2:00", "Planning");
  const planning = page.getByRole("listitem").filter({ hasText: "Planning" });
  await expect(planning).toContainText("Ada Lovelace");
  await expect(planning).not.toContainText(ownerEmail);
  await expect(page.getByRole("form", { name: "Filter by person" }).getByLabel("Person").getByRole("option", { name: "Ada Lovelace" })).toHaveCount(1);

  await page.goto("/invoices");
  await page.getByLabel("Client").selectOption({ label: "Acme" });
  await page.getByLabel("From").fill("2026-11-01");
  await page.getByLabel("To").fill("2026-11-30");
  await page.getByRole("button", { name: "Create draft" }).click();
  await expect(page.getByRole("heading", { name: "Draft invoice for Acme" })).toBeVisible();
  const form = page.getByRole("form", { name: "Dates and PDF" });
  await form.getByLabel("Show who did the work in the time specification").check();
  await form.getByRole("button", { name: "Save dates" }).click();
  await expect(form.getByRole("status")).toHaveText("Saved");

  const downloading = page.waitForEvent("download");
  await page.getByRole("link", { name: "Download PDF" }).click();
  const pdf = await getDocumentProxy(new Uint8Array(await readFile(await (await downloading).path())));
  const { text } = await extractText(pdf, { mergePages: true });
  expect(text).toContain("Ada Lovelace");
  expect(text).not.toContain(ownerEmail);
});

test("a removed colleague signs in, learns they are no longer in a workspace and creates one of their own", async ({ page, browser }) => {
  await signUpWithProject(page, `${randomUUID()}@example.com`);
  const graceEmail = `${randomUUID()}@example.com`;
  const grace = await joined(page, browser, "Grace Hopper", "member", graceEmail);
  await removeFromTeam(page, "Grace Hopper");
  await grace.context().clearCookies();

  await signIn(grace, graceEmail);

  await expect(grace).toHaveURL("/no-workspace");
  await expect(grace.getByRole("heading", { name: "You are no longer in a workspace" })).toBeVisible();
  await grace.getByLabel("Company name").fill("Hopper Consulting");
  await grace.getByRole("button", { name: "Create workspace" }).click();
  await expect(grace).toHaveURL("/settings");
  await expect(grace.getByRole("banner").getByRole("link", { name: "Invoices" })).toBeVisible();
  await grace.goto("/settings/team");
  await expect(grace.getByRole("region", { name: "Members" }).getByRole("listitem", { name: "Grace Hopper" })).toContainText("Owner");
});

test("a removed colleague joins a workspace again through an invitation link", async ({ page, browser }) => {
  await signUpWithProject(page, `${randomUUID()}@example.com`);
  const graceEmail = `${randomUUID()}@example.com`;
  const grace = await joined(page, browser, "Grace Hopper", "member", graceEmail);
  await removeFromTeam(page, "Grace Hopper");
  await grace.goto("/time");
  await expect(grace).toHaveURL("/no-workspace");

  const firstLink = linkIn((await emailsTo(graceEmail))[0]!.text);
  await page.goto("/settings/team");
  const invite = page.getByRole("form", { name: "Invite a colleague" });
  await invite.getByLabel("Email address").fill(graceEmail);
  await invite.getByLabel("Role").selectOption("admin");
  await invite.getByRole("button", { name: "Send invitation" }).click();
  await expect.poll(async () => (await emailsTo(graceEmail)).length).toBe(2);
  const link = (await emailsTo(graceEmail)).map(({ text }) => linkIn(text)).find((sent) => sent !== firstLink)!;

  await grace.goto(link);
  await grace.getByRole("button", { name: "Join the workspace" }).click();

  await expect(grace).toHaveURL("/time");
  await expect(grace.getByRole("banner").getByRole("link", { name: "Settings" })).toBeVisible();
});
