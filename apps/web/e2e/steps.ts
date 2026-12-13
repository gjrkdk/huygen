import { expect, type Locator, type Page } from "@playwright/test";

export async function addTimeEntry(page: Page, date: string, duration: string, note: string, project = "Website · Acme") {
  const addForm = page.getByRole("form", { name: "Add a time entry" });
  await addForm.getByLabel("Project").selectOption({ label: project });
  await addForm.getByLabel("Date").fill(date);
  await addForm.getByLabel("Duration").fill(duration);
  await addForm.getByLabel("Note").fill(note);
  await addForm.getByRole("button", { name: "Add entry" }).click();
  await expect(page.getByRole("listitem").filter({ hasText: note })).toBeVisible();
}

export const password = "correct horse battery";

export async function signUpWithProject(page: Page, email: string) {
  await page.goto("/sign-up");
  await expect(page.getByRole("button", { name: "Sign up" })).toBeVisible();
  await page.getByLabel("Email address").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign up" }).click();
  await expect(page).toHaveURL("/time");

  await page.getByRole("link", { name: "Clients" }).click();
  await expect(page.getByRole("heading", { name: "Clients", exact: true })).toBeVisible();
  await page.getByLabel("Name").fill("Acme");
  await page.getByLabel("Street").fill("Keizersgracht 1");
  await page.getByLabel("Postal code").fill("1015 CJ");
  await page.getByLabel("City").fill("Amsterdam");
  await page.getByLabel("Country (ISO code)").fill("NL");
  await page.getByRole("button", { name: "Add client" }).click();
  await expect(page.getByRole("listitem").filter({ hasText: "Acme" })).toBeVisible();

  await page.getByRole("link", { name: "Projects" }).click();
  await expect(page.getByRole("heading", { name: "Projects", exact: true })).toBeVisible();
  await page.getByLabel("Client").selectOption({ label: "Acme" });
  await page.getByLabel("Name", { exact: true }).fill("Website");
  await page.getByLabel("Hourly rate (EUR)").fill("95.50");
  await page.getByRole("button", { name: "Add project" }).click();
  await expect(page.getByRole("listitem").filter({ hasText: "Website" })).toBeVisible();
}

export async function addTask(page: Page, name: string) {
  const addTask = page.getByRole("form", { name: "Add a task" });
  await addTask.getByLabel("Name").fill(name);
  await addTask.getByRole("button", { name: "Add task" }).click();
  await expect(page.getByRole("listitem").filter({ hasText: name })).toBeVisible();
}

export function shortDate(date: Date) {
  return new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric" }).format(date);
}

export function daysFromToday(days: number) {
  const today = new Date();
  return new Date(today.getFullYear(), today.getMonth(), today.getDate() + days);
}

export async function editClient(page: Page, name: string, change: (client: Locator) => Promise<unknown>) {
  await page.goto("/clients");
  const client = page.getByRole("listitem").filter({ hasText: name });
  await client.getByText(name).first().click();
  await change(client);
  const saved = page.waitForResponse((response) => response.request().method() === "PUT" && response.ok());
  await client.getByRole("button", { name: "Save client" }).click();
  await saved;
}

const fakeServices = `http://localhost:${Number(process.env.E2E_PORT ?? 3197) + 1}`;

export async function setFakeEcb(state: "up" | "down") {
  const response = await fetch(`${fakeServices}/ecb/state`, { method: "PUT", body: state });
  expect(response.ok).toBe(true);
}
