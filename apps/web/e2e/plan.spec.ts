import { expect, test } from "@playwright/test";
import { joined, paysForThePlan, signUp } from "./steps";

test("with billing, the owner sees the paid plan and 29 days of free access left under the settings", async ({ page }) => {
  await signUp(page);

  await page.getByRole("link", { name: "Settings" }).click();
  await page.getByRole("link", { name: "See the plan" }).click();

  await expect(page.getByRole("heading", { level: 1, name: "Plan" })).toBeVisible();
  await expect(page.getByText("Paid plan")).toBeVisible();
  await expect(page.getByText(/^29 days of free access left, until \d{1,2} \w+ \d{4}\.$/)).toBeVisible();
});

test("the plan shows in Dutch to a browser that prefers Dutch", async ({ browser }) => {
  const page = await (await browser.newContext({ locale: "nl-NL" })).newPage();
  await signUp(page);

  await page.goto("/settings/plan");

  await expect(page.getByRole("heading", { level: 1, name: "Abonnement" })).toBeVisible();
  await expect(page.getByText("Betaald abonnement")).toBeVisible();
  await expect(page.getByText(/^Nog 29 dagen gratis toegang, tot \d{1,2} \w+ \d{4}\.$/)).toBeVisible();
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

test("the owner of a paying workspace opens the Stripe customer portal from the plan page", async ({ page }) => {
  await signUp(page);
  await paysForThePlan(page, { status: "active" });

  await page.goto("/settings/plan");
  await expect(page.getByText("Next payment on 19 December 2027.")).toBeVisible();
  await page.getByRole("button", { name: "Manage the subscription" }).click();

  await expect(page.getByRole("heading", { name: "Fake Stripe customer portal" })).toBeVisible();
  expect(new URL(page.url()).searchParams.get("return_url")).toMatch(/\/settings\/plan$/);
});

test("a subscription set to cancel shows when the paid plan ends", async ({ page }) => {
  await signUp(page);
  await paysForThePlan(page, { status: "active", cancelAtPeriodEnd: true });

  await page.goto("/settings/plan");

  await expect(page.getByText("The paid plan ends on 19 December 2027. After that the workspace has the free plan.")).toBeVisible();
  await expect(page.getByText(/^Next payment on/)).toHaveCount(0);
});

test("while a payment fails, the owner sees a notice with the portal on every page and an admin does not", async ({ page, browser }) => {
  await signUp(page);
  const admin = await joined(page, browser, "Grace Hopper", "admin");
  await paysForThePlan(page, { status: "past_due" });

  await page.goto("/time");

  const notice = page.getByRole("alert").filter({ hasText: "The last payment for the plan failed." });
  await expect(notice).toBeVisible();
  await expect(notice.getByRole("button", { name: "Manage the subscription" })).toBeVisible();
  await admin.goto("/time");
  await expect(admin.getByText("The last payment for the plan failed.", { exact: false })).toHaveCount(0);
});

test("with billing, no page tells the owner, an admin or a member that Huygen is in beta", async ({ page, browser }) => {
  await signUp(page);
  const admin = await joined(page, browser, "Grace Hopper", "admin");
  const member = await joined(page, browser, "Alan Turing", "member");

  const everyone = ["/time", "/clients", "/projects", "/tasks", "/profile"];
  const forAdmins = [...everyone, "/invoices", "/settings", "/settings/plan", "/settings/team", "/settings/import"];
  for (const { visitor, paths } of [
    { visitor: page, paths: forAdmins },
    { visitor: admin, paths: forAdmins },
    { visitor: member, paths: everyone },
  ]) {
    for (const path of paths) {
      await visitor.goto(path);
      await expect(visitor.getByRole("heading", { level: 1 })).toBeVisible();
      await expect(visitor.getByRole("link", { name: /^Signed in as / })).toBeVisible();
      await expect(visitor.getByText("Huygen is in beta")).toHaveCount(0);
    }
  }
});
