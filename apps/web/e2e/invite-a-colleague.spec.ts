import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import { emailsTo } from "./fake-email-outbox";
import { password } from "./steps";

test("the owner invites a colleague, who signs up through the emailed link and joins the workspace only", async ({ page, browser }) => {
  const ownerEmail = `${randomUUID()}@example.com`;
  const colleagueEmail = `${randomUUID()}@example.com`;
  await page.goto("/sign-up");
  await expect(page.getByRole("button", { name: "Sign up" })).toBeVisible();
  await page.getByLabel("Your name").fill("Ada Lovelace");
  await page.getByLabel("Email address").fill(ownerEmail);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign up" }).click();
  await expect(page).toHaveURL("/time");

  await page.getByRole("link", { name: `Signed in as ${ownerEmail}` }).click();
  await page.getByLabel("Name").fill("Ada Lovelace");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("status")).toHaveText("Saved.");

  await page.goto("/settings/team");
  const invite = page.getByRole("form", { name: "Invite a colleague" });
  await invite.getByLabel("Email address").fill(colleagueEmail);
  await invite.getByLabel("Role").selectOption("member");
  await invite.getByRole("button", { name: "Send invitation" }).click();
  await expect(invite.getByRole("status")).toHaveText(`Invitation sent to ${colleagueEmail}.`);
  const openInvitation = page.getByRole("region", { name: "Open invitations" }).getByRole("listitem", { name: colleagueEmail });
  await expect(openInvitation).toContainText("Member");

  await invite.getByLabel("Email address").fill(colleagueEmail);
  await invite.getByRole("button", { name: "Send invitation" }).click();
  await expect(invite.getByRole("alert")).toHaveText("This email address already has an open invitation. Revoke it to send a new one.");

  await expect.poll(async () => (await emailsTo(colleagueEmail)).length).toBe(1);
  const [email] = await emailsTo(colleagueEmail);
  const link = /http:\/\/localhost:\d+\/invitations\/[\w-]+/.exec(email!.text)?.[0];
  expect(link).toBeTruthy();

  const colleague = await (await browser.newContext()).newPage();
  await colleague.goto(link!);
  await expect(colleague.getByRole("heading", { name: "Join the workspace" })).toBeVisible();
  await expect(colleague.getByLabel("Email address")).toHaveValue(colleagueEmail);
  await colleague.getByLabel("Your name").fill("Grace Hopper");
  await colleague.getByLabel("Email address").fill(`${randomUUID()}@example.com`);
  await colleague.getByLabel("Password").fill(password);
  await colleague.getByRole("button", { name: "Join the workspace" }).click();
  await expect(colleague.getByRole("main").getByRole("alert")).toHaveText("This invitation is for another email address. Sign up with the address it was sent to.");
  await colleague.getByLabel("Email address").fill(colleagueEmail);
  await colleague.getByRole("button", { name: "Join the workspace" }).click();
  await expect(colleague).toHaveURL("/time");

  const navigation = colleague.getByRole("banner");
  await expect(navigation.getByRole("link", { name: "Time" })).toBeVisible();
  for (const hidden of ["Invoices", "Settings", "Import", "Team"]) {
    await expect(navigation.getByRole("link", { name: hidden })).toHaveCount(0);
  }
  for (const [path, refusal] of [
    ["/invoices", "Only the owner and admins work with invoices."],
    [`/invoices/${randomUUID()}`, "Only the owner and admins work with invoices."],
    ["/settings", "Only the owner and admins work with the workspace settings."],
    ["/settings/import", "Only the owner and admins import."],
    [`/settings/import/${randomUUID()}`, "Only the owner and admins import."],
    ["/settings/team", "Only the owner and admins work with the team."],
  ]) {
    await colleague.goto(path!);
    await expect(colleague.getByRole("main").getByRole("alert")).toHaveText(refusal!);
  }
  await colleague.getByRole("link", { name: `Signed in as ${colleagueEmail}` }).click();
  await expect(colleague.getByText("No apps are connected.")).toBeVisible();

  await colleague.goto(link!);
  await expect(colleague.getByRole("main").getByRole("alert")).toHaveText("This invitation has already been used.");

  await page.reload();
  const members = page.getByRole("region", { name: "Members" });
  await expect(members.getByRole("listitem", { name: "Ada Lovelace" })).toContainText("Owner");
  await expect(members.getByRole("listitem", { name: "Grace Hopper" })).toContainText("Member");
  await expect(page.getByRole("region", { name: "Open invitations" })).toContainText("There are no open invitations.");
});

test("an admin revokes an invitation and its link stops working", async ({ page, browser }) => {
  const colleagueEmail = `${randomUUID()}@example.com`;
  await page.goto("/sign-up");
  await expect(page.getByRole("button", { name: "Sign up" })).toBeVisible();
  await page.getByLabel("Your name").fill("Ada Lovelace");
  await page.getByLabel("Email address").fill(`${randomUUID()}@example.com`);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign up" }).click();
  await expect(page).toHaveURL("/time");

  await page.goto("/settings/team");
  const invite = page.getByRole("form", { name: "Invite a colleague" });
  await invite.getByLabel("Email address").fill(colleagueEmail);
  await invite.getByLabel("Role").selectOption("admin");
  await invite.getByRole("button", { name: "Send invitation" }).click();
  const openInvitation = page.getByRole("listitem", { name: colleagueEmail });
  await expect(openInvitation).toContainText("Admin");
  await openInvitation.getByRole("button", { name: "Revoke" }).click();
  await expect(openInvitation).toHaveCount(0);

  await expect.poll(async () => (await emailsTo(colleagueEmail)).length).toBe(1);
  const link = /http:\/\/localhost:\d+\/invitations\/[\w-]+/.exec((await emailsTo(colleagueEmail))[0]!.text)![0];
  const colleague = await (await browser.newContext()).newPage();
  await colleague.goto(link);
  await expect(colleague.getByRole("main").getByRole("alert")).toHaveText("This invitation was revoked. Ask for a new invitation.");
});
