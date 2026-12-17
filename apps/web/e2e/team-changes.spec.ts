import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import { addTimeEntry, joined, signUpWithProject } from "./steps";

test("the owner changes roles, removes a member and hands over the ownership, and an admin leaves", async ({ page, browser }) => {
  await signUpWithProject(page, `${randomUUID()}@example.com`);
  const grace = await joined(page, browser, "Grace Hopper", "member");
  const alan = await joined(page, browser, "Alan Turing", "admin");
  await addTimeEntry(grace, "2026-11-03", "1:30", "Kick-off");

  await page.goto("/settings/team");
  const members = page.getByRole("region", { name: "Members" });
  const graceItem = members.getByRole("listitem", { name: "Grace Hopper" });
  const alanItem = members.getByRole("listitem", { name: "Alan Turing" });
  await graceItem.getByRole("button", { name: "Make admin" }).click();
  await expect(graceItem).toContainText("Admin");
  await graceItem.getByRole("button", { name: "Make member" }).click();
  await expect(graceItem).toContainText("Member");

  await graceItem.getByRole("button", { name: "Remove" }).click();
  await expect(graceItem.getByRole("alertdialog")).toContainText(
    "Remove Grace Hopper? Their time stays, shown as Grace Hopper (removed).",
  );
  await graceItem.getByRole("button", { name: "Remove Grace Hopper" }).click();
  await expect(graceItem).toHaveCount(0);
  await grace.goto("/time");
  await expect(grace).toHaveURL("/no-workspace");

  await page.goto("/invoices");
  await page.getByLabel("Client").selectOption({ label: "Acme" });
  await page.getByLabel("From").fill("2026-11-01");
  await page.getByLabel("To").fill("2026-11-30");
  await page.getByRole("button", { name: "Create draft" }).click();
  await expect(page.getByRole("heading", { name: "Draft invoice for Acme" })).toBeVisible();
  await expect(page.getByRole("row").filter({ hasText: "3 Nov 2026 · Kick-off · Grace Hopper (removed)" })).toContainText("1:30");

  await page.goto("/settings/team");

  await alanItem.getByRole("button", { name: "Make owner" }).click();
  await alanItem.getByRole("button", { name: "Make Alan Turing the owner" }).click();
  await expect(alanItem).toContainText("Owner");
  await expect(alanItem.getByRole("button", { name: /^(Make|Remove)/ })).toHaveCount(0);

  await page.goto("/profile");
  await page.getByRole("button", { name: "Leave the workspace" }).click();
  await page.getByRole("button", { name: "Leave for good" }).click();
  await expect(page).toHaveURL("/no-workspace");

  await alan.goto("/settings/team");
  await expect(alan.getByRole("region", { name: "Members" }).getByRole("listitem")).toHaveCount(1);
  await alan.goto("/profile");
  await expect(alan.getByRole("button", { name: "Leave the workspace" })).toHaveCount(0);

  await alan.goto("/time/week?date=2026-11-03");
  const graceRow = alan.getByRole("row").filter({ has: alan.getByRole("rowheader", { name: /^Grace Hopper \(removed\): / }) });
  await expect(graceRow).toContainText("1:30");
  await expect(graceRow.getByRole("textbox")).toHaveCount(0);
});
