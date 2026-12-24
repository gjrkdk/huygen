import { expect, test } from "@playwright/test";
import { signUp } from "./steps";

const sourceCode = "https://github.com/gjrkdk/huygen";

const english = {
  title: "Huygen: time tracking and invoicing",
  description: "Track your hours, turn them into invoices and get paid. Open source, hosted by Bold Innovations BV.",
  calendar: "Hours suggested from your calendar",
  calendarExplanation:
    "Connect Google Calendar and Huygen suggests hours from your own events. It only reads, stores no events, and nothing becomes an hour until you approve it.",
  links: [
    ["Sign up", "/sign-up"],
    ["Sign in", "/sign-in"],
    ["Privacy statement", "/legal/en/privacy"],
    ["Terms", "/legal/en/terms"],
    ["Source code", sourceCode],
  ],
} as const;

const dutch = {
  title: "Huygen: tijdregistratie en facturatie",
  description: "Registreer je uren, maak er facturen van en krijg betaald. Open source, gehost door Bold Innovations BV.",
  calendar: "Uren voorgesteld uit je agenda",
  calendarExplanation:
    "Koppel Google Agenda en Huygen stelt uren voor uit je eigen afspraken. Huygen leest alleen, bewaart geen afspraken, en niets wordt een uur totdat jij het goedkeurt.",
  links: [
    ["Aanmelden", "/sign-up"],
    ["Inloggen", "/sign-in"],
    ["Privacyverklaring", "/legal/nl/privacy"],
    ["Voorwaarden", "/legal/nl/terms"],
    ["Broncode", sourceCode],
  ],
} as const;

test.describe("without JavaScript", () => {
  test.use({ javaScriptEnabled: false });

  for (const { locale, language, texts } of [
    { locale: "en-GB", language: "en", texts: english },
    { locale: "de-DE", language: "en", texts: english },
    { locale: "nl-NL", language: "nl", texts: dutch },
  ]) {
    test.describe(`in a ${locale} browser`, () => {
      test.use({ locale });

      test(`a visitor reads the home page in "${language}" without being redirected`, async ({ page }) => {
        const response = await page.goto("/");

        expect(response?.status()).toBe(200);
        expect(response?.request().redirectedFrom()).toBeNull();
        await expect(page).toHaveURL("/");
        await expect(page.getByRole("main")).toHaveAttribute("lang", language);
        await expect(page.getByRole("heading", { level: 1, name: texts.title })).toBeVisible();
        await expect(page.getByText(texts.description)).toBeVisible();
        await expect(page.getByRole("heading", { level: 2, name: texts.calendar })).toBeVisible();
        await expect(page.getByText(texts.calendarExplanation)).toBeVisible();
        const links = page.getByRole("link");
        await expect(links).toHaveText(texts.links.map(([name]) => name));
        for (const [index, [, href]] of texts.links.entries()) await expect(links.nth(index)).toHaveAttribute("href", href);
        await expect(page).toHaveTitle(texts.title);
        await expect(page.locator('meta[name="description"]')).toHaveAttribute("content", texts.description);
      });
    });
  }
});

for (const [name, path] of english.links.filter(([, href]) => href !== sourceCode)) {
  test(`the link "${name}" on the home page opens its page`, async ({ page }) => {
    await page.goto("/");
    await page.getByRole("link", { name, exact: true }).click();

    await expect(page).toHaveURL(path);
    await expect(page.getByRole("heading", { level: 1 })).not.toHaveText(english.title);
    expect((await page.reload())?.status()).toBe(200);
  });
}

test("the home page is used with the keyboard and fits the width of a phone", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await page.goto("/");

  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
  for (const [name] of english.links) {
    await page.keyboard.press("Tab");
    await expect(page.getByRole("link", { name, exact: true })).toBeFocused();
  }
});

test("the home page sends a signed-in user to their hours", async ({ page }) => {
  await signUp(page);

  await page.goto("/");

  await expect(page).toHaveURL("/time");
  await expect(page.getByRole("heading", { name: english.title })).toHaveCount(0);
});

test("a visitor who asks for another page still signs in first and is brought back to it", async ({ page }) => {
  await page.goto("/clients?archived=true");

  await expect(page).toHaveURL(`/sign-in?${new URLSearchParams({ next: "/clients?archived=true" })}`);
});
