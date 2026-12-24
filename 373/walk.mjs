import { createRequire } from "node:module";
import { existsSync, readdirSync, readFileSync, mkdirSync } from "node:fs";
const { chromium, expect } = createRequire("/home/worker/work/huygen/373/apps/web/package.json")("@playwright/test");
const base = "http://localhost:3373";
const out = `${process.env.TMPDIR}/v373/out`;
mkdirSync(out, { recursive: true });
const browser = await chromium.launch();
const context = await browser.newContext({ baseURL: base, timezoneId: "Europe/Amsterdam", viewport: { width: 1000, height: 900 }, recordVideo: { dir: `${out}/video`, size: { width: 1000, height: 900 } } });
const page = await context.newPage();
page.setDefaultTimeout(90_000);
expect.configure({ timeout: 90_000 });
const started = Date.now();
const marks = {};
const slow = expect.configure({ timeout: 90_000 });

function linkIn(email) {
  const dir = `${process.env.TMPDIR}/v373/outbox`;
  if (!existsSync(dir)) return undefined;
  for (const file of readdirSync(dir)) {
    const raw = readFileSync(`${dir}/${file}`, "utf8").replace(/=\r?\n/g, "").replace(/=3D/g, "=");
    if (raw.includes(email)) return /http:\/\/localhost:\d+\/confirm-email\/[\w.-]+/.exec(raw)?.[0];
  }
}
async function newUser(name) {
  await context.clearCookies();
  const email = `${name}-${started}@example.com`;
  await page.goto("/sign-up");
  await page.waitForLoadState("networkidle");
  await page.getByLabel("Your name").fill("Test User");
  await page.getByLabel("Email address").fill(email);
  await page.getByLabel("Password").fill("correct horse battery");
  const terms = page.getByRole("checkbox", { name: "I agree to the terms and the privacy statement." });
  if (await terms.count()) await terms.check();
  await page.getByRole("button", { name: "Sign up" }).click();
  await slow.poll(() => linkIn(email) ?? "").not.toBe("");
  await page.goto(linkIn(email));
  await page.getByRole("button", { name: "Confirm and sign in" }).click();
  await slow(page).toHaveURL(/\/time$/);
}
async function addLink(path) {
  await page.goto("/profile");
  await page.waitForLoadState("networkidle");
  const region = page.getByRole("region", { name: "Calendar" });
  await region.getByLabel("Link of the calendar").fill(`webcal://calendar.example.test/${path}`);
  const answer = page.waitForResponse((r) => r.url().endsWith("/v1/profile/calendar-links") && r.request().method() === "POST");
  await region.getByRole("button", { name: "Add calendar link" }).click();
  const response = await answer;
  console.log(path, "POST", response.status(), await response.text());
  return region;
}
async function suggestions(label, shot) {
  const api = await page.request.get("/v1/calendar-suggestions?date=2026-12-27&timeZone=Europe%2FAmsterdam");
  const body = await api.json();
  console.log(label, "API", api.status(), body.suggestions.map((s) => `${s.date} ${s.start} ${s.title}`).join(" | "));
  await page.clock.setSystemTime(new Date("2026-12-27T20:00:00+01:00"));
  await page.goto("/time");
  const items = page.getByRole("listitem", { name: /^Suggested from your calendar/ });
  await slow(items).toHaveCount(body.suggestions.length);
  console.log(label, "UI", JSON.stringify(await items.evaluateAll((els) => els.map((e) => e.getAttribute("aria-label")))));
  marks[label] = (Date.now() - started) / 1000;
  await page.screenshot({ path: `${out}/${shot}`, fullPage: true });
  await page.mouse.move(500, 500);
  for (let i = 0; i < 6; i++) { await page.mouse.wheel(0, 300); await page.waitForTimeout(500); }
  marks[`${label}-end`] = (Date.now() - started) / 1000;
}

await newUser("intact");
await addLink("intact.ics");
await suggestions("intact", "0-intact.png");

await newUser("rrule");
let region = await addLink("rrule.ics");
await slow(region.getByRole("listitem", { name: "Huygen test" })).toBeVisible();
marks.add = (Date.now() - started) / 1000;
await page.screenshot({ path: `${out}/4-link-added.png`, fullPage: true });
await page.waitForTimeout(2000);
marks["add-end"] = (Date.now() - started) / 1000;
await suggestions("rrule", "1-rrule.png");

await newUser("colon");
region = await addLink("colon.ics");
await slow(region.getByRole("listitem", { name: "Huygen test" })).toBeVisible();
await suggestions("colon", "2-colon.png");

await newUser("page");
region = await addLink("page.ics");
await slow(region.getByRole("alert")).toBeVisible();
console.log("page alert:", await region.getByRole("alert").innerText());
await expect(region.getByRole("listitem")).toHaveCount(0);
await page.screenshot({ path: `${out}/3-web-page-refused.png`, fullPage: true });
await page.waitForTimeout(2000);
console.log(JSON.stringify(marks));
await context.close();
await browser.close();
