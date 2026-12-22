import { createRequire } from "node:module";
import { readdir, readFile, mkdir, writeFile } from "node:fs/promises";

const require = createRequire("/home/worker/work/huygen/314/apps/web/package.json");
const { chromium, expect } = require("@playwright/test");

const base = process.env.BASE;
const outbox = process.env.OUTBOX;
const out = process.env.OUT;
const only = process.env.ONLY ? process.env.ONLY.split(",") : null;
await mkdir(`${out}/video`, { recursive: true });

const browser = await chromium.launch();
const log = [];
const say = (line) => {
  log.push(line);
  console.log(line);
};
const context = await browser.newContext({
  baseURL: base,
  timezoneId: "Europe/Amsterdam",
  viewport: { width: 1100, height: 850 },
  recordVideo: { dir: `${out}/video`, size: { width: 1100, height: 850 } },
});
const page = await context.newPage();
page.setDefaultTimeout(30000);
const started = Date.now();
const marks = {};
const mark = (name) => (marks[name] = (Date.now() - started) / 1000);

async function linkFor(email) {
  let link;
  await expect
    .poll(async () => {
      for (const file of await readdir(outbox).catch(() => [])) {
        const raw = (await readFile(`${outbox}/${file}`, "utf8")).replace(/=\r?\n/g, "").replace(/=3D/g, "=");
        if (raw.includes(email)) link = /http:\/\/localhost:\d+\/confirm-email\/[\w.-]+/.exec(raw)?.[0] ?? link;
      }
      return link;
    })
    .toBeDefined();
  return link;
}

async function account(tag) {
  await context.clearCookies();
  const email = `${tag}-${Date.now()}@example.com`;
  await page.goto("/sign-up");
  await page.getByLabel("Your name").fill("Test Verifier");
  await page.getByLabel("Email address").fill(email);
  await page.getByLabel("Password").fill("correct horse battery");
  await page.getByRole("button", { name: "Sign up" }).click();
  await expect(page.getByText("We sent you an email")).toBeVisible();
  await page.goto(await linkFor(email));
  await page.getByRole("button", { name: "Confirm and sign in" }).click();
  await expect(page).toHaveURL(/\/time/);
  await page.goto("/clients");
  await page.getByLabel("Name").fill("Acme");
  await page.getByLabel("Street").fill("Keizersgracht 1");
  await page.getByLabel("Postal code").fill("1015 CJ");
  await page.getByLabel("City").fill("Amsterdam");
  await page.getByLabel("Country (ISO code)").fill("NL");
  await page.getByRole("button", { name: "Add client" }).click();
  await expect(page.getByRole("listitem").filter({ hasText: "Acme" })).toBeVisible();
  await page.goto("/projects");
  await page.getByLabel("Client").selectOption({ label: "Acme" });
  await page.getByLabel("Name", { exact: true }).fill("Website");
  await page.getByLabel("Hourly rate (EUR)").fill("95.50");
  await page.getByRole("button", { name: "Add project" }).click();
  await expect(page.getByRole("listitem").filter({ hasText: "Website" })).toBeVisible();
}

const question = () => page.getByRole("listitem", { name: /^How long did this take/ });
const blocks = () => page.getByRole("listitem", { name: /^Suggested from your activity/ });
const hours = () => page.getByRole("listitem").filter({ hasText: "From activity" });
const approveAll = () => page.getByRole("button", { name: "Approve all with a project" });
const shot = async (locator, name) => {
  await locator.scrollIntoViewIfNeeded();
  await page.waitForTimeout(700);
  await page.screenshot({ path: `${out}/${name}.png` });
};
const project = { label: "Website · Acme" };
const day = () => ({ date: new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Amsterdam" }).format(new Date()), timeZone: "Europe/Amsterdam" });
const api = async (method, path, data) => {
  const response = await page.request.fetch(`/v1${path}`, { method, data, headers: { origin: base } });
  const text = await response.text();
  let body;
  try {
    body = JSON.parse(text);
  } catch {
    body = text;
  }
  return { status: response.status(), body };
};
const list = async () => (await api("GET", `/activity-suggestions?${new URLSearchParams(day())}`)).body.suggestions;
const entries = async () => (await api("GET", "/time-entries")).body.days.flatMap((d) => d.entries);

const scenarios = {
  async question() {
    await account("q");
    await page.goto("/time");
    mark("c1");
    await expect(question()).toHaveCount(1);
    await expect(question()).toContainText("21:40");
    await expect(question()).not.toContainText(/\d\d:\d\d to \d\d:\d\d/);
    await shot(question(), "c1-question");
    say(`C1 UI: ${JSON.stringify(await question().innerText())}`);

    await page.goto("/tasks");
    const addTask = page.getByRole("form", { name: "Add a task" });
    await addTask.getByLabel("Name").fill("Support");
    await addTask.getByRole("button", { name: "Add task" }).click();
    await expect(page.getByRole("listitem").filter({ hasText: "Support" })).toBeVisible();
    await page.goto("/projects");
    const tasks = page.getByRole("group", { name: "Tasks on Website" });
    await tasks.getByLabel("Support").check();
    await tasks.getByRole("button", { name: "Save tasks" }).click();
    await expect(page.getByRole("listitem").filter({ hasText: "Website" })).toContainText("Tasks: Support");
    await page.goto("/time");
    mark("c2");
    await expect(question().getByLabel("Project").locator("option:checked")).toHaveText("Choose a project");
    const morning = blocks().filter({ hasText: "09:15 to 10:45" });
    await morning.getByLabel("Project").selectOption(project);
    await morning.getByLabel("Task").selectOption({ label: "Support" });
    await morning.getByRole("button", { name: "Approve" }).click();
    await expect(morning).toHaveCount(0);
    await expect(question().getByLabel("Project").locator("option:checked")).toHaveText("Website · Acme");
    await expect(question().getByLabel("Task").locator("option:checked")).toHaveText("Support");
    await shot(question(), "c2-prefilled");
    await question().getByRole("button", { name: "Approve" }).click();
    await expect(question()).toContainText("Give a duration, or a start and an end");
    await shot(question(), "c2-empty-answer");
    await question().getByLabel("Duration").fill("0:40");
    await page.waitForTimeout(800);
    await question().getByRole("button", { name: "Approve" }).click();
    await expect(question()).toHaveCount(0);
    const hour = hours().filter({ hasText: "Login fails on Firefox" });
    await expect(hour).toContainText("0:40");
    await shot(hour, "c2-duration");
    mark("c2end");
    const made = (await entries()).find((e) => e.note?.includes("Firefox"));
    say(`C2 duration hour: ${JSON.stringify(made)}`);
    await page.reload();
    await expect(question()).toHaveCount(0);
  },
  async times() {
    await account("t");
    await page.goto("/time");
    await question().getByLabel("Project").selectOption(project);
    await question().getByLabel("Start").fill("21:00");
    await question().getByLabel("End").fill("21:45");
    await shot(question(), "c2-times-filled");
    await question().getByRole("button", { name: "Approve" }).click();
    await expect(question()).toHaveCount(0);
    const hour = hours().filter({ hasText: "Login fails on Firefox" });
    await expect(hour).toContainText("0:45");
    await shot(hour, "c2-times-hour");
    say(`C2 start/end hour: ${JSON.stringify((await entries()).find((e) => e.note?.includes("Firefox")))}`);
  },
  async ignore() {
    await account("i");
    await page.goto("/time");
    mark("c3");
    await shot(question(), "c3-before");
    await question().getByRole("button", { name: "Ignore" }).click();
    await expect(question()).toHaveCount(0);
    await page.waitForTimeout(800);
    await page.reload();
    await expect(blocks().first()).toBeVisible();
    await expect(question()).toHaveCount(0);
    await shot(blocks().last(), "c3-after-reload");
    mark("c3end");
    const kinds = (await list()).map((s) => s.kind);
    say(`C3 REST kinds after ignore: ${kinds.join(", ")}; hours: ${(await entries()).length}`);
    expect(kinds).not.toContain("moment_question");
  },
  async covered() {
    await account("c");
    await page.goto("/time");
    mark("c4");
    await expect(question()).toHaveCount(1);
    const weekly = page.getByRole("listitem", { name: "Suggested from your calendar: Weekly" }).first();
    await weekly.getByRole("button", { name: "Change" }).click();
    await weekly.getByLabel("Project").selectOption(project);
    await weekly.getByLabel("Start").fill("21:00");
    await weekly.getByLabel("End").fill("22:00");
    await shot(weekly, "c4-hour-over-moment");
    await weekly.getByRole("button", { name: "Approve" }).click();
    await expect(weekly.getByLabel("Start")).toHaveCount(0);
    await page.reload();
    await expect(blocks().first()).toBeVisible();
    await expect(question()).toHaveCount(0);
    await shot(page.getByRole("listitem").filter({ hasText: "From the calendar" }).first(), "c4-no-question");
    mark("c4end");
    const all = await list();
    say(`C4 REST after hour 21:00-22:00: ${all.map((s) => s.kind).join(", ")}; 21:40 present: ${all.some((s) => s.moments.some((m) => m.time === "21:40"))}`);
  },
  async approveAllOnlyQuestion() {
    await account("a");
    await page.goto("/time");
    mark("c5");
    await question().getByLabel("Project").selectOption(project);
    const first = blocks().filter({ hasText: "13:05 to 13:45" });
    await first.getByLabel("Project").selectOption(project);
    await first.getByRole("button", { name: "Approve" }).click();
    await expect(first).toHaveCount(0);
    await expect(question().getByLabel("Project").locator("option:checked")).toHaveText("Website · Acme");
    await expect(approveAll()).toHaveCount(1);
    await shot(approveAll(), "c5-before");
    const before = await hours().count();
    await approveAll().click();
    await expect(approveAll()).toHaveCount(0);
    await expect(question()).toHaveCount(1);
    await shot(question(), "c5-after");
    mark("c5end");
    say(`C5 activity hours ${before} -> ${await hours().count()}; questions left ${await question().count()}; approve all buttons ${await approveAll().count()}`);
    say(`C5 REST after: ${(await list()).map((s) => `${s.kind}:${s.projectId ? "project" : "none"}`).join(", ")}`);
  },
  async rest() {
    await account("r");
    await page.goto("/time");
    const project_ = (await api("GET", "/projects")).body;
    const projectId = (project_.projects ?? project_)[0].id;
    let all = await list();
    const q = all.find((s) => s.kind === "moment_question");
    const block = all.find((s) => s.kind === "block");
    say(`C6 list kinds: ${all.map((s) => s.kind).join(", ")}`);
    say(`C6 question: ${JSON.stringify(q)}`);
    const approve = async (s, extra) => {
      const result = await api("POST", `/activity-suggestions/${s.id}/approve`, { ...day(), projectId, ...extra });
      say(`C6 approve ${s.kind} ${JSON.stringify(extra)} -> ${result.status} ${JSON.stringify(result.body)}`);
      return result;
    };
    expect((await approve(q, {})).status).toBe(422);
    expect((await approve(block, { duration: "0:30" })).status).toBe(422);
    expect((await approve(q, { duration: "0:45" })).status).toBe(201);
    await account("r2");
    const p2 = (await api("GET", "/projects")).body;
    const id2 = (p2.projects ?? p2)[0].id;
    const q2 = (await list()).find((s) => s.kind === "moment_question");
    const result = await api("POST", `/activity-suggestions/${q2.id}/approve`, { ...day(), projectId: id2, start: "21:00", end: "22:15" });
    say(`C6 approve moment_question {start 21:00, end 22:15} -> ${result.status} ${JSON.stringify(result.body)}`);
    expect(result.status).toBe(201);
    const again = await api("POST", `/activity-suggestions/${q2.id}/approve`, { ...day(), projectId: id2, duration: "1:00" });
    say(`C6 approve same question again -> ${again.status} ${JSON.stringify(again.body)}`);
  },
  async limits() {
    await account("l");
    await page.goto("/time");
    mark("c1b");
    const group = blocks().filter({ hasText: "Fix the footer" });
    await expect(group).toContainText("18:45 to 19:05");
    await shot(group, "c1-limit-before");
    const weekly = page.getByRole("listitem", { name: "Suggested from your calendar: Weekly" }).first();
    await weekly.getByRole("button", { name: "Change" }).click();
    await weekly.getByLabel("Project").selectOption(project);
    await weekly.getByLabel("Start").fill("18:00");
    await weekly.getByLabel("End").fill("19:01");
    await weekly.getByRole("button", { name: "Approve" }).click();
    await expect(weekly.getByLabel("Start")).toHaveCount(0);
    await page.reload();
    const asked = question().filter({ hasText: "Fix the footer" });
    await expect(asked).toHaveCount(1);
    await expect(asked).not.toContainText(/\d\d:\d\d to \d\d:\d\d/);
    await expect(asked.getByRole("list", { name: "What this rests on" }).getByRole("listitem")).toContainText(["19:01", "19:02"]);
    await shot(asked, "c1-limit-question");
    mark("c1bend");
    say(`C1 limit: ${JSON.stringify(await asked.innerText())}`);
  },
};

let failed = false;
for (const [name, run] of Object.entries(scenarios)) {
  if (only ? !only.includes(name) : name === "limits") continue;
  try {
    await run();
    say(`PASS ${name}`);
  } catch (error) {
    failed = true;
    say(`FAIL ${name}: ${error.message}`);
    await page.screenshot({ path: `${out}/fail-${name}.png`, fullPage: true });
  }
}
await context.close();
await browser.close();
await writeFile(`${out}/walk-${only ? only.join("-") : "main"}.log`, `${log.join("\n")}\n`);
await writeFile(`${out}/marks-${only ? only.join("-") : "main"}.json`, JSON.stringify(marks));
process.exit(failed ? 1 : 0);
