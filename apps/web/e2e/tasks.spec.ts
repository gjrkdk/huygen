import { randomUUID } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";

async function signUpWithProject(page: Page) {
  await page.goto("/sign-up");
  await expect(page.getByRole("button", { name: "Sign up" })).toBeVisible();
  await page.getByLabel("Email address").fill(`${randomUUID()}@example.com`);
  await page.getByLabel("Password").fill("correct horse battery");
  await page.getByRole("button", { name: "Sign up" }).click();
  await expect(page).toHaveURL("/time");

  await page.getByRole("link", { name: "Clients" }).click();
  await page.getByLabel("Name").fill("Acme");
  await page.getByLabel("Street").fill("Keizersgracht 1");
  await page.getByLabel("Postal code").fill("1015 CJ");
  await page.getByLabel("City").fill("Amsterdam");
  await page.getByLabel("Country (ISO code)").fill("NL");
  await page.getByRole("button", { name: "Add client" }).click();
  await expect(page.getByRole("listitem").filter({ hasText: "Acme" })).toBeVisible();

  await page.getByRole("link", { name: "Projects" }).click();
  await page.getByLabel("Client").selectOption({ label: "Acme" });
  await page.getByLabel("Name", { exact: true }).fill("Website");
  await page.getByLabel("Hourly rate (EUR)").fill("95.50");
  await page.getByRole("button", { name: "Add project" }).click();
  await expect(page.getByRole("listitem").filter({ hasText: "Website" })).toBeVisible();
}

async function addTask(page: Page, name: string) {
  const addTask = page.getByRole("form", { name: "Add a task" });
  await addTask.getByLabel("Name").fill(name);
  await addTask.getByRole("button", { name: "Add task" }).click();
  await expect(page.getByRole("listitem").filter({ hasText: name })).toBeVisible();
}

test("a user keeps tasks, chooses them for a project and records time on one", async ({ page }) => {
  await signUpWithProject(page);

  await page.getByRole("link", { name: "Tasks" }).click();
  await expect(page.getByText("No tasks yet.")).toBeVisible();
  const addTask = page.getByRole("form", { name: "Add a task" });
  await addTask.getByRole("button", { name: "Add task" }).click();
  await expect(addTask.getByLabel("Name")).toHaveAccessibleDescription("A task needs a name.");
  await addTask.getByLabel("Name").fill("Design");
  await addTask.getByRole("button", { name: "Add task" }).click();
  await expect(page.getByRole("listitem").filter({ hasText: "Design" })).toContainText("Billable");
  await addTask.getByLabel("Name").fill("Meeting");
  await addTask.getByRole("button", { name: "Add task" }).click();
  const meeting = page.getByRole("listitem").filter({ hasText: "Meeting" });
  await expect(meeting).toContainText("Billable");

  await meeting.getByRole("button", { name: "Edit" }).click();
  await meeting.getByLabel("Name").fill("Meetings");
  await meeting.getByLabel("Billable").uncheck();
  await meeting.getByRole("button", { name: "Save" }).click();
  await expect(meeting).toContainText("Meetings");
  await expect(meeting).toContainText("Not billable");

  await page.getByRole("link", { name: "Projects" }).click();
  const websiteTasks = page.getByRole("group", { name: "Tasks on Website" });
  await websiteTasks.getByLabel("Design").check();
  await websiteTasks.getByLabel("Meetings").check();
  await websiteTasks.getByRole("button", { name: "Save tasks" }).click();
  await expect(page.getByRole("listitem").filter({ hasText: "Website" })).toContainText("Tasks: Design, Meetings");

  await page.getByRole("link", { name: "Time" }).click();
  const addForm = page.getByRole("form", { name: "Add a time entry" });
  await addForm.getByLabel("Project").selectOption({ label: "Website · Acme" });
  await expect(addForm.getByLabel("Task").locator("option")).toHaveText(["No task", "Design", "Meetings"]);
  await addForm.getByLabel("Task").selectOption({ label: "Design" });
  await addForm.getByLabel("Date").fill("2026-12-04");
  await addForm.getByLabel("Duration").fill("2");
  await addForm.getByLabel("Note").fill("Homepage");
  await addForm.getByRole("button", { name: "Add entry" }).click();
  const homepage = page.getByRole("listitem").filter({ hasText: "Homepage" });
  await expect(homepage).toContainText("Design");

  await homepage.getByRole("button", { name: "Edit" }).click();
  await expect(homepage.getByLabel("Task").locator("option:checked")).toHaveText("Design");
  await homepage.getByLabel("Task").selectOption({ label: "No task" });
  await homepage.getByRole("button", { name: "Save" }).click();
  await expect(homepage.getByRole("button", { name: "Edit" })).toBeVisible();
  await expect(homepage).not.toContainText("Design");
});

test("a user archives a task in use, which entries keep, and deletes a task no entry uses", async ({ page }) => {
  await signUpWithProject(page);
  await page.getByRole("link", { name: "Tasks" }).click();
  await addTask(page, "Design");
  await addTask(page, "Typo");
  await page.getByRole("link", { name: "Projects" }).click();
  const websiteTasks = page.getByRole("group", { name: "Tasks on Website" });
  await websiteTasks.getByLabel("Design").check();
  await websiteTasks.getByRole("button", { name: "Save tasks" }).click();
  await expect(page.getByRole("listitem").filter({ hasText: "Website" })).toContainText("Tasks: Design");
  await page.getByRole("link", { name: "Time" }).click();
  const addForm = page.getByRole("form", { name: "Add a time entry" });
  await addForm.getByLabel("Project").selectOption({ label: "Website · Acme" });
  await addForm.getByLabel("Task").selectOption({ label: "Design" });
  await addForm.getByLabel("Date").fill("2026-12-04");
  await addForm.getByLabel("Duration").fill("2");
  await addForm.getByLabel("Note").fill("Homepage");
  await addForm.getByRole("button", { name: "Add entry" }).click();
  await expect(page.getByRole("listitem").filter({ hasText: "Homepage" })).toContainText("Design");

  await page.getByRole("link", { name: "Tasks" }).click();
  const active = page.getByRole("list", { name: "Tasks", exact: true });
  const design = active.getByRole("listitem").filter({ hasText: "Design" });
  await design.getByRole("button", { name: "Delete" }).click();
  await design.getByRole("button", { name: "Yes, delete task" }).click();
  await expect(design).toContainText("This task is used by time entries and cannot be deleted. Archive it instead.");
  await design.getByRole("button", { name: "Archive" }).click();
  const archived = page.getByRole("list", { name: "Archived tasks" });
  await expect(archived.getByRole("listitem").filter({ hasText: "Design" })).toBeVisible();
  await expect(active.getByRole("listitem")).toHaveCount(1);

  const typo = active.getByRole("listitem").filter({ hasText: "Typo" });
  await typo.getByRole("button", { name: "Delete" }).click();
  await typo.getByRole("button", { name: "Yes, delete task" }).click();
  await expect(page.getByText("Every task is archived.")).toBeVisible();

  await page.getByRole("link", { name: "Projects" }).click();
  await expect(page.getByRole("listitem").filter({ hasText: "Website" })).toContainText("Tasks: Design (archived)");
  await expect(websiteTasks.getByLabel("Design (archived)")).toBeChecked();
  await expect(websiteTasks.getByRole("checkbox")).toHaveCount(1);
  await expect(page.getByLabel("New rate for Website applies to").locator("option")).toHaveText([
    "the whole project",
    "Design (archived)",
  ]);

  await page.getByRole("link", { name: "Time" }).click();
  await addForm.getByLabel("Project").selectOption({ label: "Website · Acme" });
  await expect(addForm.getByLabel("Task").locator("option")).toHaveText(["No task"]);
  const homepage = page.getByRole("listitem").filter({ hasText: "Homepage" });
  await expect(homepage).toContainText("Design");
  await homepage.getByRole("button", { name: "Edit" }).click();
  await expect(homepage.getByLabel("Task").locator("option:checked")).toHaveText("Design");
  await homepage.getByLabel("Duration").fill("3");
  await homepage.getByRole("button", { name: "Save" }).click();
  await expect(homepage.getByRole("button", { name: "Edit" })).toBeVisible();
  await expect(homepage).toContainText("Design");

  await page.getByRole("link", { name: "Tasks" }).click();
  await archived.getByRole("listitem").filter({ hasText: "Design" }).getByRole("button", { name: "Unarchive" }).click();
  await expect(active.getByRole("listitem").filter({ hasText: "Design" })).toBeVisible();
});

test("a user gives a task on a project its own rate from a date in the past, which its entries from that date on get", async ({
  page,
}) => {
  await signUpWithProject(page);
  await page.getByRole("link", { name: "Tasks" }).click();
  await addTask(page, "Design");
  await page.getByRole("link", { name: "Projects" }).click();
  const websiteTasks = page.getByRole("group", { name: "Tasks on Website" });
  await websiteTasks.getByLabel("Design").check();
  await websiteTasks.getByRole("button", { name: "Save tasks" }).click();
  await expect(page.getByRole("listitem").filter({ hasText: "Website" }).first()).toContainText("Tasks: Design");

  await page.getByRole("link", { name: "Time" }).click();
  const addForm = page.getByRole("form", { name: "Add a time entry" });
  await addForm.getByLabel("Project").selectOption({ label: "Website · Acme" });
  await addForm.getByLabel("Task").selectOption({ label: "Design" });
  await addForm.getByLabel("Date").fill("2026-11-10");
  await addForm.getByLabel("Duration").fill("1");
  await addForm.getByLabel("Note").fill("Wireframes");
  await addForm.getByRole("button", { name: "Add entry" }).click();
  await expect(page.getByRole("listitem").filter({ hasText: "Wireframes" })).toContainText("€95.50");

  await page.getByRole("link", { name: "Projects" }).click();
  await page.getByLabel("New hourly rate for Website (EUR)").fill("120");
  await page.getByLabel("New rate for Website applies to").selectOption({ label: "Design" });
  await page.getByLabel("New rate for Website starts on").fill("2026-11-01");
  await page.getByRole("button", { name: "Add rate" }).click();
  const history = page.getByRole("list", { name: "Rate history of Website" });
  await expect(history.getByRole("listitem").filter({ hasText: "for Design" })).toHaveText(
    "€120.00 per hour for Design from 1 Nov 2026",
  );

  await page.getByRole("link", { name: "Time" }).click();
  await expect(page.getByRole("listitem").filter({ hasText: "Wireframes" })).toContainText("€120.00");
});
