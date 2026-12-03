import { expect, test } from "@playwright/test";

test("the start page shows what the database answered through the API", async ({ page }) => {
  await page.goto("/");

  await expect(page.getByRole("heading", { name: "Huygen" })).toBeVisible();
  await expect(page.getByText(/The database answered at \d{2}:\d{2}:\d{2} UTC/)).toBeVisible();
});
