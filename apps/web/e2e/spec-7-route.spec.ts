import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import { emailsTo } from "./fake-email-outbox";
import { addTimeEntry, password, signUpWithProject } from "./steps";

test("the owner invites a member, who logs time on a project billing by person without seeing rates, and after removing them their time stays on the draft", async ({ page, browser }) => {
  const ownerEmail = `${randomUUID()}@example.com`;
  const colleagueEmail = `${randomUUID()}@example.com`;
  await signUpWithProject(page, ownerEmail);
  await page.getByRole("link", { name: `Signed in as ${ownerEmail}` }).click();
  await expect(page).toHaveURL("/profile");
  await page.getByLabel("Name").fill("Ada Lovelace");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("status")).toHaveText("Saved.");

  await page.goto("/settings/team");
  const invite = page.getByRole("form", { name: "Invite a colleague" });
  await invite.getByLabel("Email address").fill(colleagueEmail);
  await invite.getByLabel("Role").selectOption("member");
  await invite.getByRole("button", { name: "Send invitation" }).click();
  await expect(invite.getByRole("status")).toHaveText(`Invitation sent to ${colleagueEmail}.`);

  await expect.poll(async () => (await emailsTo(colleagueEmail)).length).toBe(1);
  const link = /http:\/\/localhost:\d+\/invitations\/[\w-]+/.exec((await emailsTo(colleagueEmail))[0]!.text)![0];
  const grace = await (await browser.newContext()).newPage();
  await grace.goto(link);
  await expect(grace.getByRole("heading", { name: "Join the workspace" })).toBeVisible();
  await grace.getByLabel("Your name").fill("Grace Hopper");
  await grace.getByLabel("Password").fill(password);
  await grace.getByRole("button", { name: "Join the workspace" }).click();
  await expect(grace).toHaveURL("/time");

  await page.reload();
  const graceItem = page.getByRole("region", { name: "Members" }).getByRole("listitem", { name: "Grace Hopper" });
  await expect(graceItem).toContainText("Member");
  await graceItem.getByLabel("Default rate for Grace Hopper (EUR)").fill("120");
  await graceItem.getByLabel("Default rate for Grace Hopper starts on").fill("2026-11-01");
  await graceItem.getByRole("button", { name: "Set default rate" }).click();
  await expect(graceItem.getByRole("list", { name: "Default rates of Grace Hopper" })).toContainText("€120.00 per hour from 1 Nov 2026");

  await page.goto("/projects");
  const website = page.getByRole("listitem").filter({ hasText: "Website" });
  await website.getByLabel("Website bills").selectOption("person");
  await website.getByRole("button", { name: "Save billing" }).click();
  await expect(website.getByRole("button", { name: "Add person rate" })).toBeVisible();

  await page.goto("/time");
  await addTimeEntry(page, "2026-11-02", "2:00", "Planning");
  await addTimeEntry(grace, "2026-11-03", "1:30", "Kick-off");

  const graceEntry = grace.getByRole("listitem").filter({ hasText: "Kick-off" });
  await expect(graceEntry).toContainText("1:30");
  await expect(graceEntry).not.toContainText("per hour");
  await expect(grace.getByText(/€/)).toHaveCount(0);
  const navigation = grace.getByRole("banner");
  for (const hidden of ["Invoices", "Settings", "Team"]) {
    await expect(navigation.getByRole("link", { name: hidden })).toHaveCount(0);
  }
  await grace.goto("/projects");
  await expect(grace.getByRole("listitem").filter({ hasText: "Website" })).toBeVisible();
  await expect(grace.getByText(/per hour|€/)).toHaveCount(0);
  await expect(grace.getByRole("button", { name: /^(Save billing|Save tasks|Add rate|Add person rate|Add project)$/ })).toHaveCount(0);
  await grace.goto("/invoices");
  await expect(grace.getByRole("main").getByRole("alert")).toHaveText("Only the owner and admins work with invoices.");
  await grace.goto("/settings");
  await expect(grace.getByRole("main").getByRole("alert")).toHaveText("Only the owner and admins work with the workspace settings.");

  await page.goto("/time");
  const kickOff = page.getByRole("listitem").filter({ hasText: "Kick-off" });
  await expect(kickOff).toContainText("Grace Hopper");
  await expect(kickOff).toContainText("€120.00 per hour");
  await expect(page.getByRole("listitem").filter({ hasText: "Planning" })).toContainText("€95.50 per hour");
  const filter = page.getByRole("form", { name: "Filter by person" });
  await filter.getByLabel("Person").selectOption({ label: "Grace Hopper" });
  await filter.getByRole("button", { name: "Show" }).click();
  await expect(page.getByRole("listitem").filter({ hasText: "Kick-off" })).toBeVisible();
  await expect(page.getByRole("listitem").filter({ hasText: "Planning" })).toHaveCount(0);

  await page.goto("/invoices");
  await page.getByLabel("Client").selectOption({ label: "Acme" });
  await page.getByLabel("From").fill("2026-11-01");
  await page.getByLabel("To").fill("2026-11-30");
  await page.getByRole("button", { name: "Create draft" }).click();
  await expect(page.getByRole("heading", { name: "Draft invoice for Acme" })).toBeVisible();
  const draft = page.url();
  await expect(page.getByRole("row").filter({ hasText: "2 Nov 2026 · Planning · Ada Lovelace" })).toContainText("2:00");
  await expect(page.getByRole("row").filter({ hasText: "3 Nov 2026 · Kick-off · Grace Hopper" })).toContainText("1:30");
  await expect(page.getByRole("row").filter({ hasText: "€120.00" }).first()).toBeVisible();

  await page.goto("/settings/team");
  await graceItem.getByRole("button", { name: "Remove" }).click();
  await graceItem.getByRole("button", { name: "Remove Grace Hopper" }).click();
  await expect(graceItem).toHaveCount(0);
  await grace.goto("/time");
  await expect(grace).toHaveURL(/\/sign-in/);

  await page.goto(draft);
  await expect(page.getByRole("row").filter({ hasText: "3 Nov 2026 · Kick-off · Grace Hopper (removed)" })).toContainText("1:30");
  await expect(page.getByRole("row").filter({ hasText: "2 Nov 2026 · Planning · Ada Lovelace" })).toContainText("2:00");
});
