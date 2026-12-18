import { expect, test } from "@playwright/test";

test("without HOSTED the legal pages answer 404, and the sign in page has no legal links", async ({ page }) => {
  for (const document of ["terms", "privacy", "data-processing-agreement"]) {
    expect((await page.goto(`/legal/en/${document}`))?.status()).toBe(404);
    expect((await page.goto(`/legal/nl/${document}`))?.status()).toBe(404);
  }

  await page.goto("/sign-in");
  await expect(page.getByRole("heading", { name: "Sign in to Huygen" })).toBeVisible();
  await expect(page.getByRole("navigation", { name: "Legal" })).toHaveCount(0);
});
