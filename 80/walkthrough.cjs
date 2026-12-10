const { createRequire } = require("node:module");
const fs = require("node:fs");
const { randomUUID } = require("node:crypto");

const requireFromWeb = createRequire("/home/factory/work/huygen/80/apps/web/package.json");
const { chromium, expect: baseExpect } = requireFromWeb("@playwright/test");
const expect = baseExpect.configure({ timeout: 20000 });

const OUT = process.argv[2];
const BASE = "http://localhost:3100";
const PASSWORD = "correct horse battery";
fs.mkdirSync(OUT, { recursive: true });

const t0 = Date.now();
const marks = [];
const results = [];
const mark = (name) => {
  marks.push({ name, t: (Date.now() - t0) / 1000 });
  console.log(`[${((Date.now() - t0) / 1000).toFixed(1)}s] ${name}`);
};

(async () => {
  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({
    viewport: { width: 1280, height: 800 },
    recordVideo: { dir: `${OUT}/video`, size: { width: 1280, height: 800 } },
  });
  const page = await context.newPage();
  page.setDefaultTimeout(30000);
  const shot = (name) => page.screenshot({ path: `${OUT}/${name}.png` });
  const email = `verifier-${randomUUID()}@example.com`;

  async function criterion(id, fn) {
    mark(`${id}-start`);
    try {
      await fn();
      results.push({ id, ok: true });
      console.log(`${id}: PASS`);
    } catch (err) {
      results.push({ id, ok: false, error: String(err.message).split("\n").slice(0, 6).join("\n") });
      await shot(`${id}-FAILED`).catch(() => {});
      console.log(`${id}: FAIL ${err.message.split("\n")[0]}`);
    }
    mark(`${id}-end`);
  }

  await criterion("c1", async () => {
    await page.goto(`${BASE}/projects?client=acme`);
    await expect(page).toHaveURL(/\/sign-in\?next=/);
    await shot("c1-01-sign-in-redirect");
    await page.getByRole("link", { name: "Sign up" }).click();
    mark("c1-after-click-sign-up");
    await expect(page).toHaveURL(/\/sign-up\?next=%2Fprojects%3Fclient%3Dacme$/);
    await expect(page.getByRole("heading", { name: "Create your workspace" })).toBeVisible();
    await shot("c1-02-sign-up-page-shown");
    await page.getByLabel("Email address").fill(email);
    await page.getByLabel("Password").fill(PASSWORD);
    await page.getByRole("button", { name: "Sign up" }).click();
    await expect(page).toHaveURL(/\/projects\?client=acme$/);
    await expect(page.getByRole("heading", { name: "Projects", exact: true })).toBeVisible();
    await shot("c1-03-back-on-requested-page");
  });

  await criterion("c2", async () => {
    await page.getByRole("link", { name: "Clients" }).click();
    await expect(page.getByRole("heading", { name: "Clients", exact: true })).toBeVisible();
    await page.getByLabel("Name").fill("Acme");
    await page.getByLabel("Street").fill("Keizersgracht 1");
    await page.getByLabel("Postal code").fill("1015 CJ");
    await page.getByLabel("City").fill("Amsterdam");
    await page.getByLabel("Country (ISO code)").fill("NL");
    await page.getByRole("button", { name: "Add client" }).click();
    await expect(page.getByRole("listitem").filter({ hasText: "Acme" })).toBeVisible();

    await page.getByRole("link", { name: "Projects" }).click();
    await expect(page.getByRole("heading", { name: "Projects", exact: true })).toBeVisible();
    await page.getByLabel("Client").selectOption({ label: "Acme" });
    await page.getByLabel("Name", { exact: true }).fill("Website");
    await page.getByLabel("Hourly rate (EUR)").fill("95.50");
    await page.getByRole("button", { name: "Add project" }).click();
    await expect(page.getByRole("listitem").filter({ hasText: "Website" })).toBeVisible();

    await page.getByRole("link", { name: "Tasks" }).click();
    await expect(page.getByRole("heading", { name: "Tasks", exact: true })).toBeVisible();
    const addTask = page.getByRole("form", { name: "Add a task" });
    await addTask.getByLabel("Name").fill("Design");
    await addTask.getByRole("button", { name: "Add task" }).click();
    await expect(page.getByRole("listitem").filter({ hasText: "Design" })).toBeVisible();
    await shot("c2-01-task-added");

    mark("c2-before-projects-tasks");
    await page.getByRole("link", { name: "Projects" }).click();
    const websiteTasks = page.getByRole("group", { name: "Tasks on Website" });
    await websiteTasks.getByLabel("Design").check();
    await websiteTasks.getByRole("button", { name: "Save tasks" }).click();
    await expect(page.getByRole("listitem").filter({ hasText: "Website" })).toContainText("Tasks: Design");
    await shot("c2-02-tasks-saved-on-website");
  });

  const videoPath = await page.video().path();
  await context.close();
  await browser.close();
  fs.copyFileSync(videoPath, `${OUT}/session.webm`);
  fs.writeFileSync(`${OUT}/marks.json`, JSON.stringify({ email: "(random verifier address)", marks, results }, null, 2));
  console.log("RESULTS", JSON.stringify(results.map((r) => ({ id: r.id, ok: r.ok }))));
})().catch((err) => {
  console.error("SCRIPT ERROR", err);
  process.exit(1);
});
