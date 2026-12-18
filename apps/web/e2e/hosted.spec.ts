import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import { agreeToTheTerms, confirmationLinkSentTo, emailConfirmationSent, joined, password, signUp, termsAgreement } from "./steps";

const agreementMissing = "Agree to the terms and the privacy statement to sign up.";

test("signing up on the hosted version is refused without agreeing to the terms, and works with it", async ({ page }) => {
  const email = `${randomUUID()}@example.com`;
  await page.goto("/sign-up");
  await page.getByLabel("Your name").fill("Ada Lovelace");
  await page.getByLabel("Email address").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign up" }).click();

  await expect(termsAgreement(page)).toHaveAccessibleDescription(agreementMissing);
  await expect(page.getByText(emailConfirmationSent)).toHaveCount(0);

  await agreeToTheTerms(page);
  await page.getByRole("button", { name: "Sign up" }).click();
  await expect(page.getByText(emailConfirmationSent)).toBeVisible();
  await page.goto(await confirmationLinkSentTo(email));
  await expect(page).toHaveURL("/time");

  await page.getByRole("link", { name: `Signed in as ${email}` }).click();
  await expect(page.getByText(/^You agreed to the terms and the privacy statement on \d{1,2} \w+ \d{4}\.$/)).toBeVisible();
});

test("signing up through an invitation on the hosted version asks for the agreement too", async ({ page, browser }) => {
  await signUp(page);
  const colleague = await joined(page, browser, "Grace Hopper", "member");

  await colleague.getByRole("link", { name: /^Signed in as / }).click();
  await expect(colleague.getByText(/^You agreed to the terms and the privacy statement on /)).toBeVisible();
});

test("the sign up and sign in pages link to the terms, the privacy statement and the data processing agreement", async ({ page }) => {
  for (const path of ["/sign-up", "/sign-in"]) {
    await page.goto(path);
    const legal = page.getByRole("navigation", { name: "Legal" });
    await expect(legal.getByRole("link")).toHaveText(["Terms", "Privacy statement", "Data processing agreement"]);
  }

  await page.goto("/sign-up");
  await page.getByRole("navigation", { name: "Legal" }).getByRole("link", { name: "Privacy statement" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Privacy statement" })).toBeVisible();
});

test("the three pages show in English and in Dutch", async ({ page }) => {
  const documents = [
    ["terms", "Terms", "Voorwaarden"],
    ["privacy", "Privacy statement", "Privacyverklaring"],
    ["data-processing-agreement", "Data processing agreement", "Verwerkersovereenkomst"],
  ] as const;

  for (const [document, english, dutch] of documents) {
    const response = await page.goto(`/legal/en/${document}`);
    expect(response?.status()).toBe(200);
    await expect(page.getByRole("heading", { level: 1, name: english })).toBeVisible();
    await expect(page.getByText("If the two differ, the Dutch text prevails.")).toBeVisible();

    await page.getByRole("link", { name: "Nederlands" }).click();
    await expect(page).toHaveURL(`/legal/nl/${document}`);
    await expect(page.getByRole("heading", { level: 1, name: dutch })).toBeVisible();
    await expect(page.getByText("Bij verschil tussen beide gaat de Nederlandse tekst voor.")).toBeVisible();
  }

  expect((await page.goto("/legal/de/terms"))?.status()).toBe(404);
  expect((await page.goto("/legal/en/cookies"))?.status()).toBe(404);
});

test("the app says Huygen is in beta and free for now, and the settings link to the three pages", async ({ page }) => {
  await signUp(page);

  await expect(page.getByRole("note")).toHaveText("Huygen is in beta and free for now.");

  await page.getByRole("link", { name: "Settings" }).click();
  const legal = page.getByRole("region", { name: "Terms and privacy" });
  await expect(legal.getByRole("link")).toHaveText(["Terms", "Privacy statement", "Data processing agreement"]);
  await legal.getByRole("link", { name: "Data processing agreement" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Data processing agreement" })).toBeVisible();
});
