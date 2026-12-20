import { expect, test, type Page } from "@playwright/test";
import { signUp } from "./steps";

async function addClient(page: Page, name: string) {
  const form = page.locator("form").filter({ has: page.getByRole("button", { name: "Add client" }) });
  await form.getByLabel("Name").fill(name);
  await form.getByLabel("Street").fill("Keizersgracht 1");
  await form.getByLabel("Postal code").fill("1015 CJ");
  await form.getByLabel("City").fill("Amsterdam");
  await form.getByLabel("Country (ISO code)").fill("nl");
  await form.getByRole("button", { name: "Add client" }).click();
}

test("on the free plan, a third client is refused with a link to the plan page", async ({ page }) => {
  await signUp(page);
  await page.getByRole("link", { name: "Clients" }).click();

  await addClient(page, "Acme");
  await expect(page.getByRole("listitem").filter({ hasText: "Acme" })).toBeVisible();
  await addClient(page, "Globex");
  await expect(page.getByRole("listitem").filter({ hasText: "Globex" })).toBeVisible();
  await addClient(page, "Initech");

  const refusal = page.getByRole("alert").filter({ hasText: "The free plan has at most 2 clients." });
  await expect(refusal).toHaveText("The free plan has at most 2 clients. Adding another client needs the paid plan, which you can upgrade to. See the plan");
  await expect(page.getByRole("listitem").filter({ hasText: "Initech" })).toHaveCount(0);

  await refusal.getByRole("link", { name: "See the plan" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Plan" })).toBeVisible();
  await expect(page.getByText("Free plan")).toBeVisible();
});

test("the refusal shows in Dutch to a browser that prefers Dutch", async ({ browser }) => {
  const page = await (await browser.newContext({ locale: "nl-NL" })).newPage();
  await signUp(page);
  await page.getByRole("link", { name: "Clients" }).click();

  await addClient(page, "Acme");
  await expect(page.getByRole("listitem").filter({ hasText: "Acme" })).toBeVisible();
  await addClient(page, "Globex");
  await expect(page.getByRole("listitem").filter({ hasText: "Globex" })).toBeVisible();
  await addClient(page, "Initech");

  await expect(page.getByRole("alert").filter({ hasText: "Het gratis abonnement heeft maximaal 2 klanten." })).toBeVisible();
  await expect(page.getByRole("link", { name: "Bekijk het abonnement" })).toHaveAttribute("href", "/settings/plan");
});
