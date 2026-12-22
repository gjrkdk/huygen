import { randomUUID } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import { giveTheWorkspaceACountry, joined, password, signUp } from "./steps";

function accountDeletion(page: Page) {
  return page.getByRole("region", { name: "Delete your account" });
}

async function signInFails(page: Page, email: string) {
  await page.goto("/sign-in");
  await page.getByLabel("Email address").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("main").getByRole("alert")).toHaveText("The email address or password is wrong.");
}

test("a user deletes their account after typing their email address, once they own no workspace with others", async ({ page, browser }) => {
  const ownerEmail = await signUp(page);
  const adminEmail = `${randomUUID()}@example.com`;
  const admin = await joined(page, browser, "Grace Hopper", "admin", adminEmail);
  await giveTheWorkspaceACountry(page);

  await page.goto("/profile");
  await expect(accountDeletion(page)).toContainText(
    "You own Studio B.V., which has other members. Hand the ownership to an admin or delete that workspace first.",
  );
  await expect(accountDeletion(page).getByRole("button", { name: "Delete your account" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: /GitHub|Linear/ })).toHaveCount(0);

  await admin.goto("/profile");
  const adminDeletion = accountDeletion(admin);
  await adminDeletion.getByRole("button", { name: "Delete your account" }).click();
  await expect(adminDeletion).toContainText("No workspace is deleted with your account.");
  await adminDeletion.getByLabel(`Type ${adminEmail} to confirm`).fill(ownerEmail);
  await adminDeletion.getByRole("button", { name: "Delete for good" }).click();
  await expect(adminDeletion.getByRole("alert")).toHaveText(`Type your email address, ${adminEmail}, to delete your account.`);
  await adminDeletion.getByLabel(`Type ${adminEmail} to confirm`).fill(adminEmail);
  await adminDeletion.getByRole("button", { name: "Delete for good" }).click();
  await expect(admin).toHaveURL(/\/sign-in$/);
  await admin.goto("/time");
  await expect(admin).toHaveURL(/\/sign-in\?next=%2Ftime$/);
  await signInFails(admin, adminEmail);

  await page.goto("/profile");
  const ownerDeletion = accountDeletion(page);
  await ownerDeletion.getByRole("button", { name: "Delete your account" }).click();
  await expect(ownerDeletion.getByRole("list", { name: "Deleted with your account" }).getByRole("listitem")).toHaveText(["Studio B.V."]);
  await expect(ownerDeletion).toContainText("This cannot be undone. Invoices may have to be kept for years by law");
  await expect(ownerDeletion.getByRole("link", { name: "invoice list" })).toHaveAttribute("href", "/invoices");
  await ownerDeletion.getByLabel(`Type ${ownerEmail} to confirm`).fill(ownerEmail);
  await ownerDeletion.getByRole("button", { name: "Delete for good" }).click();
  await expect(page).toHaveURL(/\/sign-in$/);
  await signInFails(page, ownerEmail);
});
