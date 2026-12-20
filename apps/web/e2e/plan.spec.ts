import { expect, test } from "@playwright/test";
import { joined, signUp } from "./steps";

test("with billing, the owner sees the paid plan and 30 days of free access left under the settings", async ({ page }) => {
  await signUp(page);

  await page.getByRole("link", { name: "Settings" }).click();
  await page.getByRole("link", { name: "See the plan" }).click();

  await expect(page.getByRole("heading", { level: 1, name: "Plan" })).toBeVisible();
  await expect(page.getByText("Paid plan")).toBeVisible();
  await expect(page.getByText(/^30 days of free access left, until \d{1,2} \w+ \d{4}\.$/)).toBeVisible();
});

test("the plan shows in Dutch to a browser that prefers Dutch", async ({ browser }) => {
  const page = await (await browser.newContext({ locale: "nl-NL" })).newPage();
  await signUp(page);

  await page.goto("/settings/plan");

  await expect(page.getByRole("heading", { level: 1, name: "Abonnement" })).toBeVisible();
  await expect(page.getByText("Betaald abonnement")).toBeVisible();
  await expect(page.getByText(/^Nog 30 dagen gratis toegang, tot \d{1,2} \w+ \d{4}\.$/)).toBeVisible();
});

test("a member does not see the plan", async ({ page, browser }) => {
  await signUp(page);
  const member = await joined(page, browser, "Grace Hopper", "member");

  await member.goto("/settings/plan");

  await expect(member.getByText("Only the owner and admins see the plan.")).toBeVisible();
  await expect(member.getByText("Paid plan")).toHaveCount(0);
});

test("the owner without a subscription can pay monthly or yearly", async ({ page }) => {
  await signUp(page);

  await page.goto("/settings/plan");

  await expect(page.getByRole("button", { name: "Pay monthly" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Pay yearly" })).toBeVisible();
});

test("an admin sees the plan but cannot pay", async ({ page, browser }) => {
  await signUp(page);
  const admin = await joined(page, browser, "Grace Hopper", "admin");

  await admin.goto("/settings/plan");

  await expect(admin.getByText("Paid plan")).toBeVisible();
  await expect(admin.getByRole("button", { name: "Pay monthly" })).toHaveCount(0);
  await expect(admin.getByRole("button", { name: "Pay yearly" })).toHaveCount(0);
});

test("back from Stripe Checkout, the owner is told the paid plan shows once Stripe confirms the payment", async ({ page }) => {
  await signUp(page);

  await page.goto("/settings/plan?checkout=completed");

  await expect(page.getByRole("status")).toHaveText(
    "Thank you for paying. The paid plan shows here as soon as Stripe confirms the payment; reload the page in a moment.",
  );
  await expect(page.getByRole("button", { name: "Pay monthly" })).toHaveCount(0);
});
