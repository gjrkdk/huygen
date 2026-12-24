import { createHmac, randomUUID } from "node:crypto";
import { expect, type Browser, type Locator, type Page } from "@playwright/test";
import { emailsTo } from "./fake-email-outbox";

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

export const emailConfirmationSent =
  "We sent you an email with a link to confirm your address. Follow it within 24 hours to sign in to your new workspace.";

export async function confirmationLinkSentTo(email: string) {
  let link: string | undefined;
  await expect
    .poll(async () => {
      const sent = (await emailsTo(email)).map(({ text }) => /http:\/\/localhost:\d+\/confirm-email\/[\w.-]+/.exec(text)?.[0]);
      link = sent.filter((found) => found !== undefined).at(-1);
      return link;
    })
    .toBeDefined();
  return link!;
}

export function termsAgreement(page: Page) {
  return page.getByRole("checkbox", { name: "I agree to the terms and the privacy statement." });
}

export async function agreeToTheTerms(page: Page) {
  await termsAgreement(page).check();
}

export async function fillSignUp(page: Page, email: string) {
  await page.goto("/sign-up");
  await expect(page.getByRole("button", { name: "Sign up" })).toBeVisible();
  await page.getByLabel("Your name").fill("Ada Lovelace");
  await page.getByLabel("Email address").fill(email);
  await page.getByLabel("Password").fill(password);
  await agreeToTheTerms(page);
  await page.getByRole("button", { name: "Sign up" }).click();
  await expect(page.getByText(emailConfirmationSent)).toBeVisible();
}

export async function followConfirmationLink(page: Page, email: string) {
  await page.goto(await confirmationLinkSentTo(email));
  await page.getByRole("button", { name: "Confirm and sign in" }).click();
}

export async function signUp(page: Page, email = `${randomUUID()}@example.com`) {
  await fillSignUp(page, email);
  await followConfirmationLink(page, email);
  await expect(page).toHaveURL("/time");
  return email;
}

export async function signUpWithProject(page: Page, email: string) {
  await signUp(page, email);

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

export async function addClient(page: Page, name: string) {
  const form = page.locator("form").filter({ has: page.getByRole("button", { name: "Add client" }) });
  await form.getByLabel("Name").fill(name);
  await form.getByLabel("Street").fill("Keizersgracht 1");
  await form.getByLabel("Postal code").fill("1015 CJ");
  await form.getByLabel("City").fill("Amsterdam");
  await form.getByLabel("Country (ISO code)").fill("nl");
  await form.getByRole("button", { name: "Add client" }).click();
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

export interface FakeStripeSubscription {
  status: "active" | "past_due" | "canceled";
  cancelAtPeriodEnd?: boolean;
}

const endOfPeriod = Date.parse("2027-12-19T15:00:00Z") / 1000;

async function deliverStripeEvent(page: Page, type: string, object: unknown) {
  const body = JSON.stringify({ id: `evt_${randomUUID()}`, object: "event", type, data: { object } });
  const timestamp = Math.floor(Date.now() / 1000);
  const signature = createHmac("sha256", "whsec_end_to_end").update(`${timestamp}.${body}`).digest("hex");
  const response = await page.request.post("/webhooks/stripe", {
    headers: { "content-type": "application/json", "stripe-signature": `t=${timestamp},v1=${signature}` },
    data: body,
  });
  expect(response.status()).toBe(200);
}

export async function paysForThePlan(page: Page, { status, cancelAtPeriodEnd = false }: FakeStripeSubscription) {
  const session = await page.request.get("/v1/session");
  const { workspaceId } = (await session.json()) as { workspaceId: string };
  const id = `sub_${workspaceId}`;
  const subscription = {
    id,
    object: "subscription",
    customer: `cus_${workspaceId}`,
    status,
    currency: "eur",
    cancel_at: null,
    cancel_at_period_end: cancelAtPeriodEnd,
    metadata: { workspace_id: workspaceId },
    items: {
      data: [{ quantity: 1, current_period_end: endOfPeriod, price: { currency: "eur", unit_amount: 900, recurring: { interval: "month" } } }],
    },
  };
  const kept = await fetch(`${fakeServices}/stripe/state/subscriptions/${id}`, { method: "PUT", body: JSON.stringify(subscription) });
  expect(kept.ok).toBe(true);
  if (status === "past_due") {
    await deliverStripeEvent(page, "invoice.payment_failed", {
      id: `in_${workspaceId}`,
      object: "invoice",
      parent: { type: "subscription_details", subscription_details: { subscription: id, metadata: { workspace_id: workspaceId } } },
    });
  } else {
    await deliverStripeEvent(page, "customer.subscription.updated", subscription);
  }
}

export async function giveTheWorkspaceACountry(page: Page) {
  await page.goto("/settings");
  await page.getByLabel("Company name").fill("Studio B.V.");
  await page.getByLabel("Country").fill("NL");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByRole("status").filter({ hasText: "Settings saved." })).toBeVisible();
}

export async function openImport(page: Page) {
  await page.goto("/settings");
  await page.getByRole("link", { name: "Import from Harvest or a CSV file" }).click();
  await expect(page.getByRole("heading", { name: "Import", exact: true })).toBeVisible();
}

export async function fetchFromHarvest(page: Page, token: string) {
  await openImport(page);
  await page.getByLabel("Personal access token").fill(token);
  await page.getByLabel("Account id").fill("1000");
  await page.getByRole("button", { name: "Fetch from Harvest" }).click();
}

export function previewRow(page: Page, kind: string) {
  return page.getByRole("row").filter({ has: page.getByRole("rowheader", { name: kind, exact: true }) });
}

export async function joined(owner: Page, browser: Browser, name: string, role: "admin" | "member", address = `${randomUUID()}@example.com`) {
  await owner.goto("/settings/team");
  const invite = owner.getByRole("form", { name: "Invite a colleague" });
  await invite.getByLabel("Email address").fill(address);
  await invite.getByLabel("Role").selectOption(role);
  await invite.getByRole("button", { name: "Send invitation" }).click();
  await expect(invite.getByRole("status")).toHaveText(`Invitation sent to ${address}.`);
  await expect.poll(async () => (await emailsTo(address)).length).toBe(1);
  const link = /http:\/\/localhost:\d+\/invitations\/[\w-]+/.exec((await emailsTo(address))[0]!.text)![0];
  const colleague = await (await browser.newContext()).newPage();
  await colleague.goto(link);
  await expect(colleague.getByRole("heading", { name: "Join the workspace" })).toBeVisible();
  await colleague.getByLabel("Your name").fill(name);
  await colleague.getByLabel("Password").fill(password);
  await agreeToTheTerms(colleague);
  await colleague.getByRole("button", { name: "Join the workspace" }).click();
  await expect(colleague).toHaveURL("/time");
  return colleague;
}
