import { expect, test } from "@playwright/test";
import { addClient, paysForThePlan, signUp } from "./steps";

test("a workspace above the free plan after its subscription ended is told it is read only", async ({ page }) => {
  await signUp(page);
  await paysForThePlan(page, { status: "active" });
  await page.getByRole("link", { name: "Clients" }).click();
  for (const name of ["Acme", "Globex", "Initech"]) {
    await addClient(page, name);
    await expect(page.getByRole("listitem").filter({ hasText: name })).toBeVisible();
  }
  await paysForThePlan(page, { status: "canceled" });

  await page.goto("/time");

  await expect(
    page.getByRole("status").filter({ hasText: "This workspace is read only, because it is above the free plan: 3 clients, where the free plan has at most 2." }),
  ).toBeVisible();
  await expect(page.getByText("Huygen is in beta")).toHaveCount(0);
});
