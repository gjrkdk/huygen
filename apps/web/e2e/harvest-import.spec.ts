import { randomUUID } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import { signUpWithProject } from "./steps";

async function giveTheWorkspaceACountry(page: Page) {
  await page.goto("/settings");
  await page.getByLabel("Company name").fill("Studio B.V.");
  await page.getByLabel("Country").fill("NL");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByRole("status").filter({ hasText: "Settings saved." })).toBeVisible();
}

async function fetchFromHarvest(page: Page, token: string) {
  await page.goto("/settings");
  await page.getByRole("link", { name: "Import from Harvest or a CSV file" }).click();
  await expect(page.getByRole("heading", { name: "Import", exact: true })).toBeVisible();
  await page.getByLabel("Personal access token").fill(token);
  await page.getByLabel("Account id").fill("1000");
  await page.getByRole("button", { name: "Fetch from Harvest" }).click();
}

function rowOf(page: Page, kind: string) {
  return page.getByRole("row").filter({ has: page.getByRole("rowheader", { name: kind, exact: true }) });
}

test("a user imports their Harvest account, sees the time with its source and imports again without duplicates and undoes the import", async ({ page }) => {
  await signUpWithProject(page, `${randomUUID()}@example.com`);
  await giveTheWorkspaceACountry(page);

  await fetchFromHarvest(page, "a-wrong-token");
  await expect(page.getByLabel("Personal access token")).toHaveAccessibleDescription("Harvest did not accept this token and account id.");

  await page.getByLabel("Personal access token").fill("e2e-harvest-token");
  await page.getByRole("button", { name: "Fetch from Harvest" }).click();
  await expect(page.getByRole("heading", { name: "Import from Harvest" })).toBeVisible();
  await expect(rowOf(page, "Clients")).toHaveText(/Clients\s*0\s*1\s*0/);
  await expect(rowOf(page, "Projects")).toHaveText(/Projects\s*1\s*1\s*0/);
  await expect(rowOf(page, "Tasks")).toHaveText(/Tasks\s*2\s*0\s*0/);
  await expect(rowOf(page, "Time entries")).toHaveText(/Time entries\s*3\s*0/);
  const projects = page.getByRole("region", { name: "Projects" });
  await expect(projects.getByRole("listitem").filter({ hasText: "Website" })).toContainText("Already in Huygen");
  await expect(projects.getByRole("listitem").filter({ hasText: "Mobile app" })).toContainText("New");
  await expect(page.getByText("Harvest does not show a token without admin rights how a project bills")).toBeVisible();
  await expect(page.getByRole("region", { name: "Warnings" })).toContainText("Mobile app · Acme has a running timer. It is skipped");

  const numbering = page.getByRole("group", { name: "Invoice numbering" });
  await expect(numbering).toContainText("Your highest invoice number in Harvest is 1001.");
  await expect(numbering.getByLabel("Prefix")).toHaveValue("");
  await expect(numbering.getByLabel("Next number")).toHaveValue("1002");
  await page.getByRole("button", { name: "Import into Huygen" }).click();
  await expect(page.getByRole("status")).toHaveText("Imported. 3 time entries were added.");
  await page.getByRole("link", { name: "See your time" }).click();

  const imported = page.getByRole("listitem").filter({ hasText: "Homepage design" });
  await expect(imported).toContainText("Imported from Harvest");
  await expect(imported).toContainText("2:07");
  await expect(page.getByRole("listitem").filter({ hasText: "Planning call" })).toContainText("Mobile app");
  const invoicedInHarvest = page.getByRole("listitem").filter({ hasText: "App screens" });
  await expect(invoicedInHarvest).toContainText("Invoiced in Harvest #1001");
  await expect(invoicedInHarvest.getByRole("button", { name: "Edit" })).toHaveCount(0);
  await expect(invoicedInHarvest.getByRole("button", { name: "Delete" })).toHaveCount(0);
  await expect(page.getByText("A colleague's work")).toHaveCount(0);
  await expect(page.getByText("Still running")).toHaveCount(0);

  await page.goto("/settings");
  await expect(page.getByText(/The next finalised invoice gets number \d{4}-1002\./)).toBeVisible();

  await fetchFromHarvest(page, "e2e-harvest-token");
  await expect(rowOf(page, "Time entries")).toHaveText(/Time entries\s*0\s*3/);
  await page.getByLabel("Continue the invoice numbering after Harvest").uncheck();
  await expect(rowOf(page, "Projects")).toHaveText(/Projects\s*0\s*1\s*1/);
  await page.getByRole("button", { name: "Import into Huygen" }).click();
  await expect(page.getByRole("status")).toHaveText("Imported. 0 time entries were added.");
  await page.goto("/time");
  await expect(page.getByRole("listitem").filter({ hasText: "Homepage design" })).toHaveCount(1);

  await page.goto("/settings/import");
  const pastImports = page.getByRole("region", { name: "Past imports" });
  await expect(pastImports.getByRole("listitem")).toHaveCount(2);
  const first = pastImports.getByRole("listitem").filter({ hasText: "3 time entries" });
  await expect(first).toContainText("Harvest");
  await first.getByRole("button", { name: "Undo", exact: true }).click();
  await first.getByRole("button", { name: "Undo import" }).click();
  await expect(pastImports.getByRole("listitem")).toHaveCount(1);
  await page.goto("/time");
  await expect(page.getByRole("listitem").filter({ hasText: "Homepage design" })).toHaveCount(0);
  await expect(page.getByRole("listitem").filter({ hasText: "Planning call" })).toHaveCount(0);
});
