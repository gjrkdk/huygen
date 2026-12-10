import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { expect, test } from "@playwright/test";
import { extractText, getDocumentProxy } from "unpdf";
import { addTask, signUpWithProject } from "./steps";

test("a user records time on two tasks with their own rates, changes the project rate in the past and gets a line per task on the PDF", async ({
  page,
}) => {
  await page.clock.setFixedTime("2026-12-09T12:00:00Z");
  await signUpWithProject(page, `${randomUUID()}@example.com`);

  await page.getByRole("link", { name: "Tasks" }).click();
  await expect(page.getByRole("heading", { name: "Tasks", exact: true })).toBeVisible();
  await addTask(page, "Design");
  await addTask(page, "Development");

  await page.getByRole("link", { name: "Projects" }).click();
  await expect(page.getByRole("heading", { name: "Projects", exact: true })).toBeVisible();
  const websiteTasks = page.getByRole("group", { name: "Tasks on Website" });
  await websiteTasks.getByLabel("Design").check();
  await websiteTasks.getByLabel("Development").check();
  await websiteTasks.getByRole("button", { name: "Save tasks" }).click();
  const website = page.getByRole("listitem").filter({ hasText: "Website" }).first();
  await expect(website).toContainText("Tasks: Design, Development");

  const history = page.getByRole("list", { name: "Rate history of Website" });
  for (const [task, rate] of [
    ["Design", "120"],
    ["Development", "80"],
  ] as const) {
    await page.getByLabel("New hourly rate for Website (EUR)").fill(rate);
    await page.getByLabel("New rate for Website applies to").selectOption({ label: task });
    await expect(page.getByLabel("New rate for Website starts on")).toHaveValue("2026-12-09");
    await page.getByRole("button", { name: "Add rate" }).click();
    await expect(history.getByRole("listitem").filter({ hasText: `for ${task}` })).toHaveText(
      `€${rate}.00 per hour for ${task} from 9 Dec 2026 (applies today)`,
    );
  }

  await page.getByRole("link", { name: "Time" }).click();
  await expect(page.getByRole("heading", { name: "Time", exact: true })).toBeVisible();
  const startForm = page.getByRole("form", { name: "Start a timer" });
  await startForm.getByLabel("Project").selectOption({ label: "Website · Acme" });
  await startForm.getByLabel("Task").selectOption({ label: "Design" });
  await startForm.getByLabel("Note").fill("Homepage");
  await startForm.getByRole("button", { name: "Start timer" }).click();
  const running = page.getByRole("status", { name: "Running timer" });
  await expect(running).toContainText("Homepage");
  await running.getByRole("button", { name: "Stop timer" }).click();
  await expect(running).toHaveCount(0);
  const homepage = page.getByRole("listitem").filter({ hasText: "Homepage" });
  await expect(homepage).toContainText("0:01");
  await expect(homepage).toContainText("€120.00");

  await page.getByRole("link", { name: "Week view" }).click();
  await expect(page.getByRole("heading", { name: "7 Dec 2026 to 13 Dec 2026" })).toBeVisible();
  await page.getByRole("link", { name: "Previous week" }).click();
  await expect(page.getByRole("heading", { name: "30 Nov 2026 to 6 Dec 2026" })).toBeVisible();
  const addRow = page.getByRole("form", { name: "Add a row" });
  await addRow.getByLabel("Project").selectOption({ label: "Website · Acme" });
  await addRow.getByLabel("Task").selectOption({ label: "Development" });
  await addRow.getByRole("button", { name: "Add row" }).click();
  const thursday = page.getByRole("textbox", { name: "Website · Acme, Development, Thursday 3 December 2026" });
  await thursday.fill("1:30");
  await thursday.press("Enter");
  await expect(page.getByRole("row", { name: /^Website · Acme, Development/ }).getByRole("cell").last()).toHaveText(
    "1:30",
  );

  await page.getByRole("link", { name: "Projects" }).click();
  await expect(page.getByRole("heading", { name: "Projects", exact: true })).toBeVisible();
  await page.getByLabel("New hourly rate for Website (EUR)").fill("110");
  await page.getByLabel("New rate for Website applies to").selectOption({ label: "the whole project" });
  await page.getByLabel("New rate for Website starts on").fill("2026-11-01");
  await page.getByRole("button", { name: "Add rate" }).click();
  await expect(history.getByRole("listitem").filter({ hasText: "from 1 Nov 2026" })).toHaveText(
    "€110.00 per hour from 1 Nov 2026",
  );

  await page.getByRole("link", { name: "Invoices" }).click();
  await expect(page.getByRole("heading", { name: "Invoices", exact: true })).toBeVisible();
  const draftForm = page.getByRole("form", { name: "Create a draft invoice" });
  await draftForm.getByLabel("Client").selectOption({ label: "Acme" });
  await draftForm.getByLabel("From").fill("2026-11-30");
  await draftForm.getByLabel("To").fill("2026-12-09");
  await draftForm.getByRole("button", { name: "Create draft" }).click();
  await expect(page.getByRole("heading", { name: "Draft invoice for Acme" })).toBeVisible();

  const downloading = page.waitForEvent("download");
  await page.getByRole("link", { name: "Download PDF" }).click();
  const download = await downloading;
  const pdf = await getDocumentProxy(new Uint8Array(await readFile(await download.path())));
  const { text } = await extractText(pdf, { mergePages: true });
  for (const expected of [
    "Website, Design 0:01 h €120.00 21% €2.00",
    "Website, Development 1:30 h €110.00 21% €165.00",
    "Subtotal €167.00",
    "VAT 21% over €167.00 €35.07",
    "Total €202.07",
    "Website\nDesign\n€120.00 per hour\n0:01\n9 Dec 2026 Homepage 0:01",
    "Website\nDevelopment\n€110.00 per hour\n1:30\n3 Dec 2026 1:30",
  ]) {
    expect(text).toContain(expected);
  }
});
