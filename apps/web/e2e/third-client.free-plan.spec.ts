import { expect, test } from "@playwright/test";
import { addClient, signUp } from "./steps";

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
