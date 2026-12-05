import { expect, type Page } from "@playwright/test";

export async function addTimeEntry(page: Page, date: string, duration: string, note: string) {
  const addForm = page.getByRole("form", { name: "Add a time entry" });
  await addForm.getByLabel("Project").selectOption({ label: "Website · Acme" });
  await addForm.getByLabel("Date").fill(date);
  await addForm.getByLabel("Duration").fill(duration);
  await addForm.getByLabel("Note").fill(note);
  await addForm.getByRole("button", { name: "Add entry" }).click();
  await expect(page.getByRole("listitem").filter({ hasText: note })).toBeVisible();
}
