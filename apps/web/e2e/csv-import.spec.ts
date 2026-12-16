import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import { signUpWithProject } from "./steps";

const csv = [
  "Date;Person;Client;Project;Task;Hours;Description;Billed",
  "03/04/2026;Robin;Acme;Website;Design;1,5;Homepage sketches;INV-7",
  "05/04/2026;Robin;Initech;Reports;;0:45;TPS cover sheets;",
  "05/04/2026;Sam;Initech;Reports;;2;Not mine;",
].join("\n");

const toggl = [
  "User,Email,Client,Project,Task,Description,Billable,Start date,Start time,End date,End time,Duration,Tags,Amount (EUR)",
  "Anna Weber,anna@example.com,Acme,Website,Design,Homepage sketches,Yes,2026-11-02,09:00:00,2026-11-02,10:30:00,01:30:00,,142.50",
  "Anna Weber,anna@example.com,Acme,Website,Admin,Invoicing,No,2026-11-03,13:00:00,2026-11-03,13:30:00,00:30:00,,0.00",
].join("\n");

test("a user uploads a Toggl export, finds its columns filled in, changes one and imports", async ({ page }) => {
  await signUpWithProject(page, `${randomUUID()}@example.com`);
  await page.goto("/settings");
  await page.getByLabel("Company name").fill("Studio B.V.");
  await page.getByLabel("Country").fill("NL");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByRole("status").filter({ hasText: "Settings saved." })).toBeVisible();

  await page.getByRole("link", { name: "Import from Harvest or a CSV file" }).click();
  await page.getByLabel("Export", { exact: true }).setInputFiles({ name: "Toggl_Detailed_Report.csv", mimeType: "text/csv", buffer: Buffer.from(toggl) });
  await expect(page.getByLabel("Exported from")).toHaveValue("Toggl");
  await expect(page.getByText("This is an export of Toggl.")).toBeVisible();
  const columns = page.getByRole("group", { name: "Columns" });
  await expect(columns.getByLabel("Date")).toHaveValue("Start date");
  await expect(columns.getByLabel("Duration")).toHaveValue("Duration");
  await expect(columns.getByLabel("Person")).toHaveValue("User");
  await expect(columns.getByLabel("Billable")).toHaveValue("Billable");
  await expect(columns.getByLabel("Note")).toHaveValue("Description");
  await expect(columns.getByLabel("Invoiced")).toHaveValue("");

  await columns.getByLabel("Note").selectOption("Task");
  await page.getByRole("button", { name: "Read the file" }).click();

  await expect(page.getByRole("heading", { name: "Import from Toggl" })).toBeVisible();
  await page.getByLabel(/Website · Acme/).fill("95");
  await page.getByRole("button", { name: "Use these rates" }).click();
  await expect(page.getByRole("region", { name: "Warnings" })).toHaveCount(0);
  await page.getByRole("button", { name: "Import into Huygen" }).click();
  await expect(page.getByRole("status")).toHaveText("Imported. 2 time entries were added.");
  await page.getByRole("link", { name: "See your time" }).click();
  await expect(page.getByRole("listitem").filter({ hasText: "Design" })).toContainText("Imported from Toggl");
  await expect(page.getByText("Homepage sketches")).toHaveCount(0);
});

test("a user uploads a CSV, maps its columns, makes the preview's choices and imports their time", async ({ page }) => {
  await signUpWithProject(page, `${randomUUID()}@example.com`);
  await page.goto("/settings");
  await page.getByLabel("Company name").fill("Studio B.V.");
  await page.getByLabel("Country").fill("NL");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByRole("status").filter({ hasText: "Settings saved." })).toBeVisible();

  await page.getByRole("link", { name: "Import from Harvest or a CSV file" }).click();
  await page.getByLabel("Export", { exact: true }).setInputFiles({ name: "export.csv", mimeType: "text/csv", buffer: Buffer.from(csv) });
  await page.getByLabel("Exported from").fill("Timely");
  const columns = page.getByRole("group", { name: "Columns" });
  await expect(columns.getByLabel("Date")).toHaveValue("Date");
  await columns.getByLabel("Duration").selectOption("Hours");
  await columns.getByLabel("Note").selectOption("Description");
  await columns.getByLabel("Invoiced").selectOption("Billed");
  await page.getByRole("button", { name: "Read the file" }).click();

  await expect(page.getByRole("heading", { name: "Import from Timely" })).toBeVisible();
  await page.getByLabel("How does the file write its dates?").selectOption("day_month_year");
  await page.getByLabel("Which person in the file are you?").selectOption("Robin");
  await expect(page.getByRole("row").filter({ hasText: "Time entries" })).toHaveText(/Time entries\s*2\s*0/);
  await page.getByLabel(/Website · Acme/).fill("95");
  await page.getByLabel(/Reports · Initech/).fill("80,50");
  await page.getByRole("button", { name: "Use these rates" }).click();
  await expect(page.getByRole("region", { name: "Warnings" })).toHaveCount(0);

  await page.getByRole("button", { name: "Import into Huygen" }).click();
  await expect(page.getByRole("status")).toHaveText("Imported. 2 time entries were added.");
  await page.getByRole("link", { name: "See your time" }).click();
  await expect(page.getByRole("listitem").filter({ hasText: "Homepage sketches" })).toContainText("Invoiced in Timely #INV-7");
  await expect(page.getByRole("listitem").filter({ hasText: "TPS cover sheets" })).toContainText("Imported from Timely");
  await expect(page.getByText("Not mine")).toHaveCount(0);

  await page.goto("/settings/import");
  const imported = page.getByRole("region", { name: "Past imports" }).getByRole("listitem");
  await expect(imported).toContainText("Timely");
  await imported.getByRole("button", { name: "Undo", exact: true }).click();
  await imported.getByRole("button", { name: "Undo import" }).click();
  await expect(page.getByRole("region", { name: "Past imports" })).toHaveCount(0);
  await page.goto("/time");
  await expect(page.getByRole("listitem").filter({ hasText: "Homepage sketches" })).toHaveCount(0);
});
