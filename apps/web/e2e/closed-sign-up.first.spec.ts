import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";

const password = "correct horse battery";

test("under SIGN_UP=first the first account signs up, after which sign up is closed", async ({ page, request }) => {
  await page.goto("/sign-in");
  await page.getByRole("link", { name: "Sign up" }).click();
  await expect(page.getByRole("heading", { name: "Create your workspace" })).toBeVisible();
  await page.getByLabel("Your name").fill("Ada Lovelace");
  await page.getByLabel("Email address").fill(`${randomUUID()}@example.com`);
  await page.getByLabel("Password").fill(password);
  await expect(page.getByRole("checkbox")).toHaveCount(0);
  await page.getByRole("button", { name: "Sign up" }).click();
  await expect(page).toHaveURL("/time");
  await expect(page.getByRole("note")).toHaveCount(0);
  await page.goto("/settings");
  await expect(page.getByRole("heading", { level: 1, name: "Settings" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Plan" })).toHaveCount(0);
  expect((await page.goto("/settings/plan"))?.status()).toBe(404);

  await page.route("https://github.com/**", (route) => route.fulfill({ contentType: "text/html", body: "<h1>GitHub</h1>" }));
  await page.goto("/profile?provider=github-activity&error=access_denied");
  const activity = page.getByRole("region", { name: "Activity" });
  await expect(activity).toContainText("GitHub: Not connected");
  await expect(activity.getByRole("alert")).toHaveText("GitHub did not give Huygen access.");
  await activity.getByRole("button", { name: "Connect GitHub" }).click();
  await expect(page.getByRole("heading", { name: "GitHub" })).toBeVisible();
  expect(new URL(new URL(page.url()).searchParams.get("redirect_uri")!).pathname).toBe("/api/auth/callback/github-activity");
  await page.route("https://linear.app/**", (route) => route.fulfill({ contentType: "text/html", body: "<h1>Linear</h1>" }));
  await page.goto("/profile?provider=linear-activity&error=access_denied");
  await expect(activity).toContainText("Linear: Not connected");
  await expect(activity.getByRole("alert")).toHaveText("Linear did not give Huygen access.");
  await activity.getByRole("button", { name: "Connect Linear" }).click();
  await expect(page.getByRole("heading", { name: "Linear" })).toBeVisible();
  expect(new URL(page.url()).searchParams.get("scope")).toBe("read");
  expect(new URL(new URL(page.url()).searchParams.get("redirect_uri")!).pathname).toBe("/api/auth/callback/linear-activity");
  await page.context().clearCookies();

  await page.goto("/sign-up");
  await expect(page.getByRole("heading", { name: "Sign up is closed" })).toBeVisible();
  await expect(page.getByText("This server takes new accounts through an invitation only.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Sign up" })).toHaveCount(0);
  await expect(page.getByLabel("Password")).toHaveCount(0);

  await page.getByRole("link", { name: "Sign in" }).click();
  await expect(page.getByRole("heading", { name: "Sign in to Huygen" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Sign up" })).toHaveCount(0);

  const refused = await request.post("/v1/sign-up", { data: { name: "Grace Hopper", email: `${randomUUID()}@example.com`, password } });
  expect(refused.status()).toBe(403);
  expect(await refused.json()).toEqual({ error: "Sign up is closed on this server. Ask someone in a workspace to invite you." });
});
