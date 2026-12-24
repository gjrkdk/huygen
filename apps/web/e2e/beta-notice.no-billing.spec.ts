import { expect, test } from "@playwright/test";
import { joined, signUp } from "./steps";

test("hosted without billing, the app tells the owner, an admin and a member that Huygen is in beta and free for now", async ({ page, browser }) => {
  await signUp(page);
  const admin = await joined(page, browser, "Grace Hopper", "admin");
  const member = await joined(page, browser, "Alan Turing", "member");

  for (const visitor of [page, admin, member]) {
    for (const path of ["/time", "/clients"]) {
      await visitor.goto(path);
      await expect(visitor.getByRole("note")).toHaveText("Huygen is in beta and free for now.");
    }
  }
});
