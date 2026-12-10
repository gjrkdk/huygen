import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import { addTask, signUpWithProject } from "./steps";

test("a user keeps tasks, chooses them for a project and records time on one", async ({ page }) => {
  await signUpWithProject(page, `${randomUUID()}@example.com`);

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
  await expect(page.getByRole("heading", { name: "Projects", exact: true })).toBeVisible();
  const websiteTasks = page.getByRole("group", { name: "Tasks on Website" });
  await websiteTasks.getByLabel("Design").check();
  await websiteTasks.getByLabel("Meetings").check();
  await websiteTasks.getByRole("button", { name: "Save tasks" }).click();
  await expect(page.getByRole("listitem").filter({ hasText: "Website" })).toContainText("Tasks: Design, Meetings");

  await page.getByRole("link", { name: "Time" }).click();
  await expect(page.getByRole("heading", { name: "Time", exact: true })).toBeVisible();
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
  await signUpWithProject(page, `${randomUUID()}@example.com`);
  await page.getByRole("link", { name: "Tasks" }).click();
  await expect(page.getByRole("heading", { name: "Tasks", exact: true })).toBeVisible();
  await addTask(page, "Design");
  await addTask(page, "Typo");
  await page.getByRole("link", { name: "Projects" }).click();
  await expect(page.getByRole("heading", { name: "Projects", exact: true })).toBeVisible();
  const websiteTasks = page.getByRole("group", { name: "Tasks on Website" });
  await websiteTasks.getByLabel("Design").check();
  await websiteTasks.getByRole("button", { name: "Save tasks" }).click();
  await expect(page.getByRole("listitem").filter({ hasText: "Website" })).toContainText("Tasks: Design");
  await page.getByRole("link", { name: "Time" }).click();
  await expect(page.getByRole("heading", { name: "Time", exact: true })).toBeVisible();
  const addForm = page.getByRole("form", { name: "Add a time entry" });
  await addForm.getByLabel("Project").selectOption({ label: "Website · Acme" });
  await addForm.getByLabel("Task").selectOption({ label: "Design" });
  await addForm.getByLabel("Date").fill("2026-12-04");
  await addForm.getByLabel("Duration").fill("2");
  await addForm.getByLabel("Note").fill("Homepage");
  await addForm.getByRole("button", { name: "Add entry" }).click();
  await expect(page.getByRole("listitem").filter({ hasText: "Homepage" })).toContainText("Design");

  await page.getByRole("link", { name: "Tasks" }).click();
  await expect(page.getByRole("heading", { name: "Tasks", exact: true })).toBeVisible();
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
  await expect(page.getByRole("heading", { name: "Time", exact: true })).toBeVisible();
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
  await expect(page.getByRole("heading", { name: "Tasks", exact: true })).toBeVisible();
  await archived.getByRole("listitem").filter({ hasText: "Design" }).getByRole("button", { name: "Unarchive" }).click();
  await expect(active.getByRole("listitem").filter({ hasText: "Design" })).toBeVisible();
});

test("a user gives a task on a project its own rate from a date in the past, which its entries from that date on get", async ({
  page,
}) => {
  await signUpWithProject(page, `${randomUUID()}@example.com`);
  await page.getByRole("link", { name: "Tasks" }).click();
  await expect(page.getByRole("heading", { name: "Tasks", exact: true })).toBeVisible();
  await addTask(page, "Design");
  await page.getByRole("link", { name: "Projects" }).click();
  await expect(page.getByRole("heading", { name: "Projects", exact: true })).toBeVisible();
  const websiteTasks = page.getByRole("group", { name: "Tasks on Website" });
  await websiteTasks.getByLabel("Design").check();
  await websiteTasks.getByRole("button", { name: "Save tasks" }).click();
  await expect(page.getByRole("listitem").filter({ hasText: "Website" }).first()).toContainText("Tasks: Design");

  await page.getByRole("link", { name: "Time" }).click();
  await expect(page.getByRole("heading", { name: "Time", exact: true })).toBeVisible();
  const addForm = page.getByRole("form", { name: "Add a time entry" });
  await addForm.getByLabel("Project").selectOption({ label: "Website · Acme" });
  await addForm.getByLabel("Task").selectOption({ label: "Design" });
  await addForm.getByLabel("Date").fill("2026-11-10");
  await addForm.getByLabel("Duration").fill("1");
  await addForm.getByLabel("Note").fill("Wireframes");
  await addForm.getByRole("button", { name: "Add entry" }).click();
  await expect(page.getByRole("listitem").filter({ hasText: "Wireframes" })).toContainText("€95.50");

  await page.getByRole("link", { name: "Projects" }).click();
  await expect(page.getByRole("heading", { name: "Projects", exact: true })).toBeVisible();
  await page.getByLabel("New hourly rate for Website (EUR)").fill("120");
  await page.getByLabel("New rate for Website applies to").selectOption({ label: "Design" });
  await page.getByLabel("New rate for Website starts on").fill("2026-11-01");
  await page.getByRole("button", { name: "Add rate" }).click();
  const history = page.getByRole("list", { name: "Rate history of Website" });
  await expect(history.getByRole("listitem").filter({ hasText: "for Design" })).toHaveText(
    "€120.00 per hour for Design from 1 Nov 2026 (applies today)",
  );

  await page.getByRole("link", { name: "Time" }).click();
  await expect(page.getByRole("listitem").filter({ hasText: "Wireframes" })).toContainText("€120.00");
});

test("a user sees 'Not billable' instead of the rate on time for a task that is not billable, and the rate again once it is billable", async ({
  page,
}) => {
  await signUpWithProject(page, `${randomUUID()}@example.com`);
  await page.getByRole("link", { name: "Tasks" }).click();
  await expect(page.getByRole("heading", { name: "Tasks", exact: true })).toBeVisible();
  await addTask(page, "Design");
  await addTask(page, "Meeting");
  const meetingTask = page.getByRole("listitem").filter({ hasText: "Meeting" });
  await meetingTask.getByRole("button", { name: "Edit" }).click();
  await meetingTask.getByLabel("Billable").uncheck();
  await meetingTask.getByRole("button", { name: "Save" }).click();
  await expect(meetingTask).toContainText("Not billable");

  await page.getByRole("link", { name: "Projects" }).click();
  await expect(page.getByRole("heading", { name: "Projects", exact: true })).toBeVisible();
  const websiteTasks = page.getByRole("group", { name: "Tasks on Website" });
  await websiteTasks.getByLabel("Design").check();
  await websiteTasks.getByLabel("Meeting").check();
  await websiteTasks.getByRole("button", { name: "Save tasks" }).click();
  await expect(page.getByRole("listitem").filter({ hasText: "Website" })).toContainText("Tasks: Design, Meeting");

  await page.getByRole("link", { name: "Time" }).click();
  await expect(page.getByRole("heading", { name: "Time", exact: true })).toBeVisible();
  const addForm = page.getByRole("form", { name: "Add a time entry" });
  for (const [task, note] of [
    ["Design", "Homepage"],
    ["Meeting", "Standup"],
    ["No task", "Inbox"],
  ] as const) {
    await addForm.getByLabel("Project").selectOption({ label: "Website · Acme" });
    await addForm.getByLabel("Task").selectOption({ label: task });
    await addForm.getByLabel("Date").fill("2026-12-04");
    await addForm.getByLabel("Duration").fill("1");
    await addForm.getByLabel("Note").fill(note);
    await addForm.getByRole("button", { name: "Add entry" }).click();
    await expect(page.getByRole("listitem").filter({ hasText: note })).toBeVisible();
  }

  const entry = (note: string) => page.getByRole("listitem").filter({ hasText: note });
  await expect(entry("Homepage")).toContainText("€95.50 per hour");
  await expect(entry("Inbox")).toContainText("€95.50 per hour");
  await expect(entry("Standup")).toContainText("Not billable");
  await expect(entry("Standup")).not.toContainText("per hour");

  await page.getByRole("link", { name: "Tasks" }).click();
  await expect(page.getByRole("heading", { name: "Tasks", exact: true })).toBeVisible();
  const meeting = page.getByRole("listitem").filter({ hasText: "Meeting" });
  await meeting.getByRole("button", { name: "Edit" }).click();
  await meeting.getByLabel("Billable").check();
  await meeting.getByRole("button", { name: "Save" }).click();
  await expect(meeting).not.toContainText("Not billable");

  await page.getByRole("link", { name: "Time" }).click();
  await expect(entry("Standup")).toContainText("€95.50 per hour");
});
