import { randomUUID } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import { addTimeEntry, joined, signUpWithProject } from "./steps";

async function open(page: Page, name: "Clients" | "Projects" | "Time") {
  await page.getByRole("link", { name }).click();
  await expect(page.getByRole("heading", { name, exact: true })).toBeVisible();
}

async function deleteAfterConfirming(page: Page, kind: "client" | "project", name: string) {
  const item = page.getByRole("listitem").filter({ hasText: name }).first();
  await item.getByRole("button", { name: `Delete ${kind}` }).click();
  await item.getByRole("button", { name: `Yes, delete ${kind}` }).click();
  return item;
}

test("a user deletes a project and its client once the hour on the project is deleted", async ({ page }) => {
  await signUpWithProject(page, `${randomUUID()}@example.com`);
  await open(page, "Time");
  await addTimeEntry(page, "2026-12-04", "2", "Homepage");

  await open(page, "Projects");
  await expect(await deleteAfterConfirming(page, "project", "Website")).toContainText(
    "This project has time entries or a running timer, so it cannot be deleted.",
  );
  await open(page, "Clients");
  await page.getByText("Acme").first().click();
  await expect(await deleteAfterConfirming(page, "client", "Acme")).toContainText("This client has projects, so it cannot be deleted.");

  await open(page, "Time");
  const homepage = page.getByRole("listitem").filter({ hasText: "Homepage" });
  await homepage.getByRole("button", { name: "Delete" }).click();
  await homepage.getByRole("button", { name: /^Yes, delete/ }).click();
  await expect(homepage).toHaveCount(0);

  await open(page, "Projects");
  const website = page.getByRole("listitem").filter({ hasText: "Website" }).first();
  await website.getByRole("button", { name: "Delete project" }).click();
  await website.getByRole("button", { name: "Keep project" }).click();
  await deleteAfterConfirming(page, "project", "Website");
  await expect(page.getByText("No projects yet.")).toBeVisible();

  await open(page, "Clients");
  await page.getByText("Acme").first().click();
  await deleteAfterConfirming(page, "client", "Acme");
  await expect(page.getByText("No clients yet.")).toBeVisible();

  await open(page, "Time");
  await expect(page.getByRole("option", { name: "Website · Acme" })).toHaveCount(0);
});

test("a member sees no button to delete a client or a project", async ({ page, browser }) => {
  await signUpWithProject(page, `${randomUUID()}@example.com`);
  await expect(page.getByRole("button", { name: "Delete project" })).toBeVisible();
  const member = await joined(page, browser, "Grace Hopper", "member");

  await open(member, "Projects");
  await expect(member.getByText("Website")).toBeVisible();
  await expect(member.getByRole("button", { name: /delete/i })).toHaveCount(0);
  await open(member, "Clients");
  await expect(member.getByText("Acme")).toBeVisible();
  await expect(member.getByRole("button", { name: /delete/i })).toHaveCount(0);
});
