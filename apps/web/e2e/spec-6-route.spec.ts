import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import { fetchFromHarvest, giveTheWorkspaceACountry, openImport, previewRow, signUpWithProject } from "./steps";

const togglExport = [
  "User,Email,Client,Project,Task,Description,Billable,Start date,Start time,End date,End time,Duration,Tags,Amount (EUR)",
  "Anna Weber,anna@example.com,Globex,Brand refresh,Logo,Logo variants,Yes,2026-11-09,09:00:00,2026-11-09,11:15:00,02:15:00,,213.75",
  "Anna Weber,anna@example.com,Globex,Brand refresh,Admin,Timesheets,No,2026-11-10,16:00:00,2026-11-10,16:20:00,00:20:00,,0.00",
].join("\n");

test("a user switching from Harvest connects it, confirms the preview, finds the time with its source and the invoiced entry locked, imports again without anything new and undoes the import", async ({ page }) => {
  await signUpWithProject(page, `${randomUUID()}@example.com`);
  await giveTheWorkspaceACountry(page);

  await fetchFromHarvest(page, "e2e-harvest-token");
  await expect(page.getByRole("heading", { name: "Import from Harvest" })).toBeVisible();
  await expect(previewRow(page, "Time entries")).toHaveText(/Time entries\s*3\s*0/);
  await expect(page.getByRole("region", { name: "Warnings" })).toContainText(
    "Mobile app · Acme has a running timer. It is skipped; stop it in Harvest and import again to bring it over.",
  );
  const numbering = page.getByRole("group", { name: "Invoice numbering" });
  await expect(numbering).toContainText("Your highest invoice number in Harvest is 1001.");
  await expect(numbering.getByLabel("Next number")).toHaveValue("1002");
  await page.getByRole("button", { name: "Import into Huygen" }).click();
  await expect(page.getByRole("status")).toHaveText("Imported. 3 time entries were added.");

  await page.getByRole("link", { name: "See your time" }).click();
  await expect(page.getByRole("listitem").filter({ hasText: "Homepage design" })).toContainText("Imported from Harvest");
  const invoicedInHarvest = page.getByRole("listitem").filter({ hasText: "App screens" });
  await expect(invoicedInHarvest).toContainText("Invoiced in Harvest #1001; it can no longer be changed or deleted.");
  await expect(invoicedInHarvest.getByRole("button")).toHaveCount(0);
  await page.goto("/settings");
  await expect(page.getByText(/The next finalised invoice gets number \d{4}-1002\./)).toBeVisible();

  await fetchFromHarvest(page, "e2e-harvest-token");
  await expect(previewRow(page, "Time entries")).toHaveText(/Time entries\s*0\s*3/);
  await page.getByRole("button", { name: "Import into Huygen" }).click();
  await expect(page.getByRole("status")).toHaveText("Imported. 0 time entries were added.");
  await page.getByRole("link", { name: "See your time" }).click();
  await expect(page.getByRole("listitem").filter({ hasText: "Homepage design" })).toHaveCount(1);

  await openImport(page);
  const pastImports = page.getByRole("region", { name: "Past imports" });
  const harvestImport = pastImports.getByRole("listitem").filter({ hasText: "3 time entries" });
  await harvestImport.getByRole("button", { name: "Undo", exact: true }).click();
  await harvestImport.getByRole("button", { name: "Undo import" }).click();
  await expect(pastImports.getByRole("listitem")).toHaveCount(1);
  await page.goto("/time");
  await expect(page.getByRole("listitem").filter({ hasText: "Homepage design" })).toHaveCount(0);
  await expect(page.getByRole("listitem").filter({ hasText: "App screens" })).toHaveCount(0);
});

test("a user switching from Toggl uploads its export, finds the columns filled in, sets a rate in the preview and imports", async ({ page }) => {
  await signUpWithProject(page, `${randomUUID()}@example.com`);
  await giveTheWorkspaceACountry(page);

  await openImport(page);
  await page.getByLabel("Export", { exact: true }).setInputFiles({ name: "Toggl_Track_time_entries.csv", mimeType: "text/csv", buffer: Buffer.from(togglExport) });
  await expect(page.getByText("This is an export of Toggl.")).toBeVisible();
  await expect(page.getByLabel("Exported from")).toHaveValue("Toggl");
  const columns = page.getByRole("group", { name: "Columns" });
  for (const [field, column] of [
    ["Date", "Start date"],
    ["Client", "Client"],
    ["Project", "Project"],
    ["Task", "Task"],
    ["Person", "User"],
    ["Duration", "Duration"],
    ["Start", "Start time"],
    ["End", "End time"],
    ["Note", "Description"],
    ["Billable", "Billable"],
    ["Amount", ""],
    ["Invoiced", ""],
  ] as const) {
    await expect(columns.getByLabel(field, { exact: true })).toHaveValue(column);
  }
  await page.getByRole("button", { name: "Read the file" }).click();

  await expect(page.getByRole("heading", { name: "Import from Toggl" })).toBeVisible();
  await expect(previewRow(page, "Time entries")).toHaveText(/Time entries\s*2\s*0/);
  await expect(page.getByRole("region", { name: "Warnings" })).toContainText("Brand refresh · Globex has no hourly rate. Its time comes over at rate 0.");
  await page.getByLabel(/Brand refresh · Globex/).fill("95");
  await page.getByRole("button", { name: "Use these rates" }).click();
  await expect(page.getByRole("region", { name: "Warnings" })).toHaveCount(0);
  await page.getByRole("button", { name: "Import into Huygen" }).click();
  await expect(page.getByRole("status")).toHaveText("Imported. 2 time entries were added.");

  await page.getByRole("link", { name: "See your time" }).click();
  const logo = page.getByRole("listitem").filter({ hasText: "Logo variants" });
  await expect(logo).toContainText("Imported from Toggl");
  await expect(logo).toContainText("€95.00 per hour");
  await expect(logo).toContainText("2:15");
  const admin = page.getByRole("listitem").filter({ hasText: "Timesheets" });
  await expect(admin).toContainText("Imported from Toggl");
  await expect(admin).toContainText("Not billable");
  await expect(admin).toContainText("0:20");
});
