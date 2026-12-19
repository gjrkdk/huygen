import { expect, test } from "@playwright/test";

test("with Google keys the sign in page leaves for Google, asking only for the profile and the email address", async ({ page }) => {
  await page.route("https://accounts.google.com/**", (route) => route.fulfill({ contentType: "text/html", body: "<h1>Google</h1>" }));

  await page.goto("/sign-in");
  await page.getByRole("button", { name: "Continue with Google" }).click();

  await expect(page.getByRole("heading", { name: "Google" })).toBeVisible();
  const authorization = new URL(page.url());
  expect(authorization.origin + authorization.pathname).toBe("https://accounts.google.com/o/oauth2/v2/auth");
  expect(authorization.searchParams.get("scope")!.split(" ").sort()).toEqual(["email", "openid", "profile"]);
});

test("coming back from Google with a problem says what it was", async ({ page }) => {
  await page.goto("/sign-in?error=signup_disabled");

  await expect(page.getByRole("alert").filter({ hasText: "No Huygen account uses this Google address yet. Sign up first." })).toBeVisible();
});

test("with Microsoft keys the sign in page leaves for Microsoft, for work and personal accounts, asking only for the profile and the email address", async ({
  page,
}) => {
  await page.route("https://login.microsoftonline.com/**", (route) => route.fulfill({ contentType: "text/html", body: "<h1>Microsoft</h1>" }));

  await page.goto("/sign-in");
  await page.getByRole("button", { name: "Continue with Microsoft" }).click();

  await expect(page.getByRole("heading", { name: "Microsoft" })).toBeVisible();
  const authorization = new URL(page.url());
  expect(authorization.origin + authorization.pathname).toBe("https://login.microsoftonline.com/common/oauth2/v2.0/authorize");
  expect(authorization.searchParams.get("scope")!.split(" ").sort()).toEqual(["email", "openid", "profile"]);
});

test("coming back from Microsoft for an address that has an account says to sign in first and link Microsoft from the profile", async ({ page }) => {
  await page.goto("/sign-in?provider=microsoft&error=account_not_linked");

  await expect(
    page.getByRole("alert").filter({ hasText: "An account with this email address exists already. Sign in to it first, then link Microsoft from your profile." }),
  ).toBeVisible();
});
