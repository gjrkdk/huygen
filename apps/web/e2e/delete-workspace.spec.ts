import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import { giveTheWorkspaceACountry, joined, signUpWithProject } from "./steps";

test("the owner deletes the workspace after typing its name, and everyone in it lands without it", async ({ page, browser }) => {
  await signUpWithProject(page, `${randomUUID()}@example.com`);
  const admin = await joined(page, browser, "Grace Hopper", "admin");
  await giveTheWorkspaceACountry(page);

  await admin.goto("/settings");
  await expect(admin.getByRole("heading", { name: "Settings" })).toBeVisible();
  await expect(admin.getByRole("button", { name: "Delete the workspace" })).toHaveCount(0);

  await page.goto("/settings");
  const deletion = page.getByRole("region", { name: "Delete the workspace" });
  await deletion.getByRole("button", { name: "Delete the workspace" }).click();
  await expect(deletion).toContainText("This cannot be undone. Invoices may have to be kept for years by law");
  await expect(deletion.getByRole("link", { name: "invoice list" })).toHaveAttribute("href", "/invoices");

  await deletion.getByLabel("Type Studio B.V. to confirm").fill("Studio");
  await deletion.getByRole("button", { name: "Delete for good" }).click();
  await expect(deletion.getByRole("alert")).toHaveText("Type the name of the workspace, Studio B.V., to delete it.");

  await deletion.getByLabel("Type Studio B.V. to confirm").fill("Studio B.V.");
  await deletion.getByRole("button", { name: "Delete for good" }).click();

  await expect(page).toHaveURL("/no-workspace");
  await admin.goto("/projects");
  await expect(admin).toHaveURL("/no-workspace");
});
