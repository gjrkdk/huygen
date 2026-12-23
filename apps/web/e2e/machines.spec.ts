import { expect, test } from "@playwright/test";
import { signUp } from "./steps";

test("a user adds a machine, sees its token once, sees when it reported, renames it and revokes it", async ({ page, request, baseURL }) => {
  await signUp(page);
  await page.goto("/profile");
  const machines = page.getByRole("region", { name: "Machines" });
  await expect(machines).toContainText("/plugin install huygen --marketplace gjrkdk/huygen");
  await expect(machines).toContainText(`Address: ${baseURL}`);
  await expect(machines).toContainText("claude plugin install huygen@huygen");
  await expect(machines).toContainText(`HUYGEN_ADDRESS=${baseURL}`);

  await machines.getByRole("button", { name: "Add machine" }).click();
  await expect(machines.getByRole("alert")).toHaveText("Enter a name for the machine.");
  await machines.getByLabel("Name of the machine").fill("Laptop");
  await machines.getByRole("button", { name: "Add machine" }).click();

  const token = await machines.getByRole("status").locator("code").innerText();
  const laptop = machines.getByRole("listitem", { name: "Laptop" });
  await expect(laptop).toContainText("I type the prompts on this machine myself");
  await expect(laptop).toContainText("Nothing reported yet");

  const event = {
    agent: "Claude Code",
    sessionId: "session-1",
    kind: "prompt",
    at: new Date().toISOString(),
    place: { kind: "repository", id: "acme/portal", name: "acme/portal" },
    branch: "main",
  };
  const report = () => request.post("/v1/agent-events", { headers: { authorization: `Bearer ${token}` }, data: event });
  expect((await report()).status()).toBe(204);

  await page.reload();
  await expect(laptop).toContainText("Last reported");
  await expect(page.getByText(token)).toHaveCount(0);

  await page.goto("/time");
  const prompt = page.getByRole("listitem", { name: "How long did this take?: main" });
  await expect(prompt.getByRole("list", { name: "What this rests on" })).toContainText("Prompt: main");
  await expect(prompt.getByRole("list", { name: "What this rests on" })).toContainText("Claude Code, acme/portal");
  await expect(prompt.getByRole("link")).toHaveCount(0);
  await page.goto("/profile");

  await laptop.getByRole("button", { name: "Change: Laptop" }).click();
  await laptop.getByLabel("Name of the machine").fill("Server");
  await laptop.getByLabel("I type the prompts on this machine myself").uncheck();
  await laptop.getByRole("button", { name: "Save" }).click();
  const server = machines.getByRole("listitem", { name: "Server" });
  await expect(server).toContainText("I do not type the prompts on this machine myself");

  await server.getByRole("button", { name: "Revoke: Server" }).click();
  await server.getByRole("button", { name: "Revoke for good" }).click();
  await expect(server).toContainText("Revoked");
  await expect(server.getByRole("button", { name: "Revoke: Server" })).toHaveCount(0);
  expect((await report()).status()).toBe(401);

  await expect(page.getByRole("region", { name: "Delete your account" })).toContainText(
    "Your machines are deleted too, with their tokens and everything they reported.",
  );
});
