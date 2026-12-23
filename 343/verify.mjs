import { createRequire } from "node:module";
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, readdirSync, renameSync, writeFileSync } from "node:fs";

const repo = "/home/worker/work/huygen/343";
const scratch = "/home/worker/tmp/claude-1001/s/564530404889/scratchpad";
const out = `${scratch}/out`;
const base = "http://localhost:3343";
const timeZone = "Asia/Tokyo";
mkdirSync(`${out}/video`, { recursive: true });
const { chromium, expect } = createRequire(`${repo}/apps/web/package.json`)("@playwright/test");
const databaseUrl = readFileSync(`${scratch}/db.url`, "utf8").trim();
const sql = (query) => execFileSync("psql", [databaseUrl, "-Atc", query]).toString().trim();
const localDate = (back) => new Intl.DateTimeFormat("en-CA", { timeZone }).format(new Date(Date.now() - back * 86400000));
const today = localDate(0);
const yesterday = localDate(1);

const log = [];
const say = (line) => { console.log(line); log.push(line); };
let failed = 0;
function check(criterion, name, actual, expected) {
  const ok = expected instanceof RegExp ? expected.test(actual) : JSON.stringify(actual) === JSON.stringify(expected);
  if (!ok) failed++;
  say(`${ok ? "PASS" : "FAIL"} [${criterion}] ${name}: ${JSON.stringify(actual)}${ok ? "" : ` (expected ${expected instanceof RegExp ? expected : JSON.stringify(expected)})`}`);
}

const browser = await chromium.launch();
const context = await browser.newContext({ baseURL: base, timezoneId: timeZone, locale: "en-GB", viewport: { width: 1000, height: 900 }, recordVideo: { dir: `${out}/video`, size: { width: 1000, height: 900 } } });
context.setDefaultTimeout(10000);
const page = await context.newPage();
const began = Date.now();
const marks = {};
const mark = (name) => { marks[name] = (Date.now() - began) / 1000; };
const beat = (ms = 700) => page.waitForTimeout(ms);
const shot = (name, target = page) => target.screenshot({ path: `${out}/${name}.png`, ...(target === page ? { fullPage: true } : {}) });

async function api(method, path, data) {
  const response = await page.request.fetch(path, { method, data, headers: { origin: base } });
  const text = await response.text();
  return { status: response.status(), body: text ? JSON.parse(text) : null };
}
async function made(method, path, data) {
  const { status, body } = await api(method, path, data);
  if (status >= 300) throw new Error(`${method} ${path} ${status} ${JSON.stringify(body)}`);
  return body;
}

const email = `ada-${Date.now()}@example.com`;
try {
  await page.goto("/sign-up");
  await page.getByLabel("Your name").fill("Ada Lovelace");
  await page.getByLabel("Email address").fill(email);
  await page.getByLabel("Password").fill("correct horse battery");
  await page.getByRole("checkbox").first().check();
  await page.getByRole("button", { name: "Sign up" }).click();
  await expect(page.getByText("We sent you an email")).toBeVisible();
  const mails = readdirSync(`${scratch}/outbox`).map((name) => readFileSync(`${scratch}/outbox/${name}`, "utf8").replace(/=\r?\n/g, "").replace(/=3D/g, "="));
  const links = mails.filter((mail) => mail.includes(email)).flatMap((mail) => mail.match(/http:\/\/localhost:\d+\/confirm-email\/[\w.-]+/g) ?? []);
  for (const link of [...new Set(links)].reverse()) {
    await page.goto(link);
    await page.getByRole("button", { name: "Confirm and sign in" }).click();
    if (await page.waitForURL("**/time", { timeout: 4000 }).then(() => true, () => false)) break;
  }
  await expect(page).toHaveURL(/\/time$/);

  const client = await made("POST", "/v1/clients", { name: "Acme", street: "Keizersgracht 1", postalCode: "1015 CJ", city: "Amsterdam", country: "NL" });
  const project = (name, amount) => made("POST", "/v1/projects", { clientId: client.id, name, hourlyRate: { amount, currency: "EUR" }, startsOn: "2026-12-01" });
  const website = await project("Website", 9550);
  const app = await project("App", 12000);
  const task = await made("POST", "/v1/tasks", { name: "Development", billable: true });
  for (const { id } of [website, app]) await made("PUT", `/v1/projects/${id}/tasks`, { taskIds: [task.id] });
  const { token } = await made("POST", "/v1/profile/machines", { name: "Laptop", typesPrompts: false });

  let tick = 0;
  async function works(session, date, from, to, place = { kind: "repository", id: "acme/portal", name: "acme/portal" }) {
    for (const [kind, time] of [["prompt", from], ["stop", to]]) {
      const at = new Date(Date.now() - 60000 + tick++ * 50).toISOString();
      const response = await page.request.post("/v1/agent-events", { headers: { authorization: `Bearer ${token}` }, data: { agent: "Claude Code", sessionId: session, kind, at, place, branch: session } });
      if (response.status() !== 204) throw new Error(`event ${response.status()} ${await response.text()}`);
      const updated = sql(`update agent_events set occurred_at='${date}T${time}+09:00' where session_id='${session}' and reported_at='${at}'`);
      if (updated !== "UPDATE 1") throw new Error(`backdate: ${updated}`);
    }
  }
  const notes = { kind: "folder", id: "notes", name: "notes" };
  await works("login", yesterday, "16:01:00", "16:58:00");
  await works("login", today, "09:03:20", "09:10:00");
  await works("login", today, "10:00:00", "10:41:01");
  await works("review", today, "10:32:00", "11:07:00");
  await works("notes", today, "13:02:00", "13:18:30", notes);

  const listing = async () => (await made("GET", `/v1/agent-sessions?date=${today}&timeZone=${timeZone}`)).days;
  const agentTimes = async () => JSON.stringify((await listing()).map((day) => ({ ...day, sessions: day.sessions.map(({ booking, ...rest }) => ({ ...rest, places: rest.places.map(({ id }) => id) })) })));
  const time = async () => { await page.goto("/time"); await page.waitForLoadState("networkidle"); };
  const region = page.getByRole("region", { name: "Agent time" }).first();
  const item = (branch) => region.getByRole("listitem").filter({ hasText: `branch ${branch}` }).filter({ hasText: "Claude Code on" });
  const form = page.getByRole("form", { name: "Book as my hours" });
  const bookButton = (branch) => item(branch).getByRole("button", { name: "Book as my hours" });
  const hours = page.getByRole("listitem").filter({ hasText: "From an agent session" });
  const value = (label) => form.getByLabel(label).inputValue();
  const chosen = (label) => form.getByRole("combobox", { name: label }).locator("option:checked").innerText();

  await time();
  const agentTimeBefore = await agentTimes();
  const totalBefore = await region.getByText(/^Total/).innerText();
  await item("login").getByRole("button", { name: "Choose project: acme/portal" }).click();
  await item("login").getByRole("combobox", { name: "Project" }).selectOption({ label: "Website · Acme" });
  await item("login").getByRole("combobox", { name: "Task" }).selectOption({ label: "Development" });
  await item("login").getByRole("button", { name: "Save project" }).click();
  await expect(item("login")).toContainText("Website · Acme");
  await beat();
  await shot("c1-button-on-each-session");

  mark("c1");
  check(1, "session with work 09:03:20 to 09:10:00 and 10:00:00 to 10:41:01 shows", (await item("login").innerText()).match(/\d\d:\d\d to \d\d:\d\d, \d prompts?/)[0], "09:03 to 10:41, 2 prompts");
  await bookButton("login").click();
  await expect(form).toBeVisible();
  await beat();
  check(1, "proposed start, end, project, task", [await value("Start"), await value("End"), await chosen("Project"), await chosen("Task")], ["09:00", "10:45", "Website · Acme", "Development"]);
  await shot("c1-proposed-hour", item("login"));
  const loginId = (await listing())[0].sessions.find(({ stretches }) => stretches[0].branch === "login").id;
  const ofYesterday = await made("GET", `/v1/agent-sessions/${loginId}/proposed-hour?date=${yesterday}&timeZone=${timeZone}`);
  check(1, "the same session's work of yesterday is proposed apart", [ofYesterday.start, ofYesterday.end], ["16:00", "17:00"]);
  await form.getByRole("button", { name: "Save hour" }).click();
  await expect(item("login")).toContainText("Booked as my hours:");
  await beat();
  mark("c1end");

  check(5, "the booked session shows the hour", await item("login").getByText("Booked as my hours:").innerText(), "Booked as my hours: 1:45, Website · Acme, Development");
  check(5, "book buttons left on the booked session", await bookButton("login").count(), 0);
  const second = await api("POST", `/v1/agent-sessions/${loginId}/book`, { date: today, timeZone });
  check(5, "booking it again over REST", second.status, 409);
  say(`     ${second.body.error}`);
  await shot("c5-booked", item("login"));

  mark("c4");
  await bookButton("review").click();
  await expect(form).toContainText("Overlaps with an hour you already have");
  await beat();
  check(4, "overlap named for the proposed 10:30 to 11:10", (await form.getByRole("status").innerText()).replace(/\s+/g, " "), "Overlaps with an hour you already have. You can still save it. 09:00 to 10:45, Website · Acme, Development");
  await shot("c4-overlap-of-proposed-time", item("review"));
  await form.getByLabel("Start").fill("10:45");
  await expect(form).not.toContainText("Overlaps with");
  await beat();
  check(4, "no overlap named from 10:45", (await form.getByRole("status").innerText()).trim(), "");
  await form.getByLabel("Start").fill("10:20");
  await expect(form).toContainText("Overlaps with");
  await beat();
  check(4, "overlap named again for the changed 10:20", await form.getByRole("status").innerText(), /09:00 to 10:45, Website · Acme, Development/);
  await shot("c4-overlap-of-changed-time", item("review"));
  await form.getByRole("button", { name: "Save hour" }).click();
  await expect(item("review")).toContainText("Booked as my hours:");
  await beat();
  mark("c4end");
  check(4, "saved while it overlaps", await item("review").getByText("Booked as my hours:").innerText(), /0:50, Website · Acme/);

  mark("c2");
  await bookButton("notes").click();
  await expect(form).toBeVisible();
  check(2, "place without a project: proposed times and project", [await value("Start"), await value("End"), await value("Project")], ["13:00", "13:20", ""]);
  await form.getByRole("button", { name: "Save hour" }).click();
  await beat();
  const project_ = form.getByRole("combobox", { name: "Project" });
  check(2, "saving without a project is stopped at the project", await project_.evaluate((field) => [field.validity.valueMissing, field === document.activeElement, field.validationMessage]), [true, true, "Please select an item in the list."]);
  check(2, "nothing was booked", (await listing())[0].sessions.find(({ places }) => places[0].id === "notes").booking, null);
  await shot("c2-asks-for-a-project", item("notes"));
  await project_.selectOption({ label: "App · Acme" });
  await form.getByRole("combobox", { name: "Task" }).selectOption({ label: "Development" });
  await form.getByLabel("Start").fill("13:10");
  await form.getByLabel("End").fill("14:00");
  await form.getByLabel("Note").fill("Wrote the release notes");
  await beat();
  await shot("c2-everything-changed", item("notes"));
  await form.getByRole("button", { name: "Save hour" }).click();
  await expect(item("notes")).toContainText("Booked as my hours:");
  await beat();
  mark("c2end");
  check(2, "the hour has the changes", await item("notes").getByText("Booked as my hours:").innerText(), "Booked as my hours: 0:50, App · Acme, Development, Wrote the release notes");
  await shot("c2-saved-with-changes", item("notes"));

  const entry = hours.filter({ hasText: "Wrote the release notes" });
  check(3, "the time list", (await entry.innerText()).replace(/\s+/g, " "), /App · Acme Development Wrote the release notes From an agent session €120.00 per hour 0:50/);
  check(3, "hours in the time list from an agent session", await hours.count(), 3);
  check(3, "sources stored", sql(`select source, count(*) from time_entries where workspace_id = (select workspace_id from projects where id='${website.id}') group by source`), "agent|3");
  await entry.scrollIntoViewIfNeeded();
  await shot("c3-time-list");

  check(6, "agent time of every session and day after three bookings is unchanged", (await agentTimes()) === agentTimeBefore, true);
  const shownMinutes = (await listing())[0].sessions.map(({ minutes }) => minutes);
  check(6, "minutes shown per session", shownMinutes, [48, 35, 17]);
  check(6, "total shown on the page before and after, the sum of those", [totalBefore, await region.getByText(/^Total/).innerText()], ["Total 1:40", "Total 1:40"]);
  await shot("c6-agent-time-unchanged", region);

  mark("c5");
  const reviewHour = hours.filter({ hasText: "0:50" }).filter({ hasText: "Website" });
  await reviewHour.getByRole("button", { name: "Delete" }).click();
  await reviewHour.getByRole("button", { name: "Yes, delete entry" }).click();
  await expect(bookButton("review")).toBeVisible();
  await beat(1200);
  check(5, "bookable again after deleting the hour", await bookButton("review").count(), 1);
  await shot("c5-bookable-again", item("review"));
  mark("c5end");

  const reviewId = (await listing())[0].sessions.find(({ stretches }) => stretches[0].branch === "review").id;
  const rest = [];
  async function operation(method, path, data) {
    const answer = await api(method, path, data);
    rest.push({ request: `${method} ${path}`, body: data, status: answer.status, answer: answer.body });
    return answer;
  }
  const proposed = await operation("GET", `/v1/agent-sessions/${reviewId}/proposed-hour?date=${today}&timeZone=${timeZone}`);
  check(7, "REST proposes", [proposed.status, proposed.body.start, proposed.body.end, proposed.body.overlaps.length], [200, "10:30", "11:10", 1]);
  const refused = await operation("POST", `/v1/agent-sessions/${reviewId}/book`, { date: today, timeZone, start: "11:00", end: "10:00" });
  check(7, "REST refuses an end before the start", [refused.status, refused.body.fields], [422, { end: "The end must be later than the start." }]);
  const booked = await operation("POST", `/v1/agent-sessions/${reviewId}/book`, { date: today, timeZone, projectId: app.id, taskId: task.id, start: "11:00", end: "11:30", note: "Reviewed over REST" });
  check(7, "REST books with changed project, task, times and note", [booked.status, booked.body.project.name, booked.body.task?.name, booked.body.durationMinutes, booked.body.note, booked.body.source], [201, "App", "Development", 30, "Reviewed over REST", "agent"]);
  const again = await operation("POST", `/v1/agent-sessions/${reviewId}/book`, { date: today, timeZone });
  check(7, "REST refuses a second booking", again.status, 409);
  await time();
  check(7, "the session booked over REST on the page", await item("review").getByText("Booked as my hours:").innerText(), "Booked as my hours: 0:30, App · Acme, Development, Reviewed over REST");
  await shot("c7-booked-over-rest", item("review"));
  writeFileSync(`${out}/rest-answers.json`, JSON.stringify(rest, null, 2));

  mark("c3");
  const draft = await made("POST", "/v1/invoices", { clientId: client.id, from: today, to: today });
  await page.goto(`/invoices/${draft.id}`);
  await page.waitForLoadState("networkidle");
  await beat();
  check(3, "the booked hours are on the invoice at the rates of their projects", (await page.locator("main").innerText()).replace(/\s+/g, " "), /App.*€120\.00.*Website.*€95\.50|Website.*€95\.50.*App.*€120\.00/);
  await shot("c3-on-an-invoice");
  await time();
  const onInvoice = hours.filter({ hasText: "Wrote the release notes" });
  check(3, "locked in the time list", await onInvoice.innerText(), /On an invoice; it can no longer be changed or deleted\./);
  check(3, "delete button left", await onInvoice.getByRole("button", { name: "Delete" }).count(), 0);
  check(3, "still booked while its hour is on the invoice", await bookButton("notes").count(), 0);
  await shot("c3-locked-after-invoicing");
  mark("c3end");

  await works("late", today, "15:00:00", "15:20:00");
  for (const name of ["Second", "Third"]) await made("POST", "/v1/clients", { name, street: "Damrak 1", postalCode: "1012 LG", city: "Amsterdam", country: "NL" });
  sql(`update workspaces set free_access_until = now() - interval '1 day' where id = (select workspace_id from projects where id='${website.id}')`);
  await time();
  const readOnlyHours = await hours.count();
  await bookButton("late").click();
  await expect(form).toBeVisible();
  await form.getByRole("button", { name: "Save hour" }).click();
  await expect(form.getByRole("alert")).toBeVisible();
  await beat();
  check(3, "a workspace over the limits of the free plan is read only and refuses booking", await form.getByRole("alert").innerText(), /read only/i);
  check(3, "no hour was added", (await listing())[0].sessions.find(({ stretches }) => stretches[0].branch === "late").booking, null);
  await shot("c3-read-only-refused");
  const refusedByPlan = await api("POST", `/v1/agent-sessions/${(await listing())[0].sessions.find(({ stretches }) => stretches[0].branch === "late").id}/book`, { date: today, timeZone });
  check(3, "the same over REST", refusedByPlan.status, 402);
  await time();
  check(3, "hours from an agent session before and after", [readOnlyHours, await hours.count()], [3, 3]);
} catch (error) {
  failed++;
  say(`ERROR ${error.stack}`);
  await shot("error").catch(() => {});
}
const video = page.video();
await context.close();
await browser.close();
renameSync(await video.path(), `${out}/session.webm`);
say(`${failed === 0 ? "ALL PASSED" : `${failed} FAILED`}`);
writeFileSync(`${out}/browser-checks.txt`, log.join("\n") + "\n");
writeFileSync(`${scratch}/marks.json`, JSON.stringify(marks));
