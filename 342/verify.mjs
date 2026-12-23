import { createRequire } from "node:module";
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";

const repo = "/home/worker/work/huygen/342";
const scratch = "/home/worker/tmp/claude-1001/s/082783981223/scratchpad";
const out = `${scratch}/out`;
mkdirSync(`${out}/video`, { recursive: true });
const require = createRequire(`${repo}/apps/web/package.json`);
const { chromium, expect } = require("@playwright/test");
const { openConsent, allowAndConnect } = await import(`${repo}/apps/web/e2e/mcp-client.ts`);

const timeZone = "America/Sao_Paulo";
const localDate = (daysBack) => new Intl.DateTimeFormat("en-CA", { timeZone }).format(new Date(Date.now() - daysBack * 86400000));
const today = localDate(0);
const yesterday = localDate(1);
const instant = (date, time) => new Date(`${date}T${time}:00-03:00`);

const log = [];
const say = (line) => { console.log(line); log.push(line); };
const results = [];
function check(name, actual, expected) {
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  results.push(ok);
  say(`${ok ? "PASS" : "FAIL"} ${name}\n     got      ${JSON.stringify(actual)}${ok ? "" : `\n     expected ${JSON.stringify(expected)}`}`);
}

const browser = await chromium.launch();

async function open(base) {
  const context = await browser.newContext({ baseURL: base, timezoneId: timeZone, locale: "en-GB", viewport: { width: 1000, height: 900 }, recordVideo: { dir: `${out}/video`, size: { width: 1000, height: 900 } } });
  const page = await context.newPage();
  await page.goto("/sign-up");
  await page.getByLabel("Your name").fill("Ada Lovelace");
  await page.getByLabel("Email address").fill("ada@example.com");
  await page.getByLabel("Password").fill("correct horse battery");
  await page.getByRole("button", { name: "Sign up" }).click();
  await expect(page).toHaveURL("/time");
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
  return { context, page };
}

async function addMachine(page, name, typesPrompts) {
  const response = await page.request.post("/v1/profile/machines", { data: { name, typesPrompts }, headers: { origin: new URL(page.url()).origin } });
  if (!response.ok()) throw new Error(`machine ${response.status()} ${await response.text()}`);
  const body = await response.json();
  return { name, token: body.token, id: body.machine?.id ?? body.id };
}

let tick = 0;
async function works(page, port, machine, session, date, from, to, repository = "acme/portal") {
  const start = instant(date, from);
  const end = instant(date, to);
  const events = [["prompt", start]];
  for (let at = start.getTime() + 10 * 60000; at < end.getTime(); at += 10 * 60000) events.push(["sign_of_life", new Date(at)]);
  events.push(["stop", end]);
  const url = readFileSync(`${scratch}/db-${port}.url`, "utf8");
  for (const [kind, occurred] of events) {
    const reported = new Date(Date.now() - 1000 - tick++).toISOString();
    const response = await page.request.post("/v1/agent-events", {
      headers: { authorization: `Bearer ${machine.token}` },
      data: { agent: "Claude Code", sessionId: session, kind, at: reported, place: { kind: "repository", id: repository, name: repository }, branch: session },
    });
    if (response.status() !== 204) throw new Error(`event ${response.status()} ${await response.text()}`);
    const updated = execFileSync("psql", [url, "-c", `update agent_events set occurred_at='${occurred.toISOString()}' where session_id='${session}' and reported_at='${reported}'`]).toString().trim();
    if (updated !== "UPDATE 1") throw new Error(`backdate ${updated}`);
  }
}

async function answer(page) {
  const response = await page.request.get(`/v1/activity-suggestions?date=${today}&timeZone=${encodeURIComponent(timeZone)}`);
  return { status: response.status(), body: await response.json() };
}

const short = (moment) => `${moment.time} ${moment.kind}${moment.madeWithAgent ? "*" : ""}`;
async function state(page) {
  const { body } = await answer(page);
  const days = await (await page.request.get(`/v1/agent-sessions?date=${today}&timeZone=${encodeURIComponent(timeZone)}`)).json();
  const names = new Map(days.days.flatMap((d) => d.sessions.map((s) => [s.id, `${s.start}-${s.end}`])));
  const own = body.suggestions.map((s) => {
    const day = s.date === today ? "D" : "D-1";
    if (s.kind === "gap_question") return `${day} gap ${s.start}-${s.end}`;
    const moments = s.moments.map(short).join(", ");
    return s.kind === "block" ? `${day} block ${s.start}-${s.end} [${moments}]` : `${day} question [${moments}]`;
  });
  const atSessions = body.sessionMoments
    .map((s) => `${s.date === today ? "D" : "D-1"} session ${names.get(s.sessionId)}: ${s.moments.map(short).join(", ")}`)
    .sort();
  return { own, atSessions, body };
}

async function show(label, page) {
  const s = await state(page);
  say(`\n## ${label}\nsuggestions:\n  ${s.own.join("\n  ") || "(none)"}\nsessionMoments:\n  ${s.atSessions.join("\n  ") || "(none)"}`);
  return s;
}

async function loadTime(page) {
  const loaded = page.waitForResponse((r) => r.url().includes("/v1/activity-suggestions"));
  await page.goto("/time");
  await loaded;
  await page.waitForLoadState("networkidle");
}

const sessionItem = (page, branch) => page.getByRole("listitem").filter({ hasText: branch }).filter({ hasText: "Claude Code on" }).first();
const atGitHub = (page, branch) => sessionItem(page, branch).getByRole("list", { name: "At GitHub while the agent worked" });
const shot = (page, name) => page.screenshot({ path: `${out}/${name}.png`, fullPage: true });
const listed = (locator) => locator.getByRole("listitem").allInnerTexts().then((texts) => texts.map((t) => t.replace(/\s+/g, " ").trim()));
const has = (own, text) => own.some((line) => line.includes(text));

// Server with the fake GitHub and Linear source
const { context, page } = await open("http://localhost:3342");
const laptop = await addMachine(page, "Laptop", true);
const server = await addMachine(page, "Server", false);
say(`D = ${today}, time zone ${timeZone}. Laptop: user types prompts. Server: does not. * = commit made with an agent.`);

const baseline = await show("Phase 1: no agent sessions", page);
check("baseline: agent commit 10:05 is listed under a block", has(baseline.own, "10:05 commit*"), true);
check("baseline: sessionMoments is empty", baseline.atSessions, []);
await loadTime(page);
await shot(page, "c4-before-commit-under-block");

await works(page, 3342, server, "other-repo", today, "16:00", "16:30", "northwind/shop");
await works(page, 3342, server, "during-linear", today, "12:15", "13:00");
await works(page, 3342, server, "between", today, "10:46", "11:18");
const outside = await show("Phase 2: sessions that cover nothing (other repository, during Linear work, 2 minutes away from 10:44 and 11:20)", page);
check("outside: suggestions identical to baseline", outside.own, baseline.own);
check("outside: nothing under a session", outside.atSessions, []);
await loadTime(page);
await shot(page, "c3-outside-stays-own");

await works(page, 3342, laptop, "morning", today, "09:59", "10:20");
await works(page, 3342, laptop, "yesterday", yesterday, "13:00", "13:45");
const covered = await show("Phase 3: Laptop works 09:59-10:20 today and 13:00-13:45 yesterday at acme/portal", page);
check("covered: listed per session, one minute of room on both sides (09:58 and 10:21)", covered.atSessions, [
  "D session 09:59-10:20: 09:58 commit, 10:05 commit*, 10:21 pull_request_opened",
  "D-1 session 13:00-13:45: 13:20 issue_opened, 13:41 comment",
]);
check("covered: none of these is in any suggestion", ["09:58 commit", "10:05 commit", "10:21 pull_request_opened", "13:20 issue_opened", "13:41 comment"].filter((m) => has(covered.own, m)), []);
check("covered: prompts stay the user's own", [has(covered.own, "09:59 prompt"), has(covered.own, "13:00 prompt")], [true, true]);
check("covered: uncovered 09:32, 16:05 and Linear 12:20 stay own", ["09:32 commit", "16:05 commit", "12:20 status_change", "12:55 comment"].map((m) => has(covered.own, m)), [true, true, true, true]);
await loadTime(page);
check("page: morning session lists time, kind and title", await listed(atGitHub(page, "morning")), [
  "09:58 Commit: Test the session on Safari GitHub, acme/portal",
  "10:05 Commit: Cover the session with tests GitHub, acme/portal, made with an agent",
  "10:21 Pull request opened: Repair the login on Safari GitHub, acme/portal",
]);
say(`page, morning session: ${JSON.stringify(await listed(atGitHub(page, "morning")))}`);
check("page: morning session has 3 moments", (await listed(atGitHub(page, "morning"))).length, 3);
check("page: each title is a link", await atGitHub(page, "morning").getByRole("link").evaluateAll((links) => links.map((a) => a.getAttribute("href"))), Array(3).fill("https://example.com/activity"));
check("page: 10:05 agent commit is in no block on the page", await page.getByRole("list", { name: "What this rests on" }).filter({ hasText: "Cover the session with tests" }).count(), 0);
await sessionItem(page, "morning").scrollIntoViewIfNeeded();
await sessionItem(page, "morning").screenshot({ path: `${out}/c4-commit-under-session.png` });
await shot(page, "c5-time-page");

await works(page, 3342, server, "review", today, "10:43", "10:45");
await works(page, 3342, server, "merge", today, "16:17", "16:19");
const kinds = await show("Phase 4: Server works 10:43-10:45 (review) and 16:17-16:19 (merge)", page);
check("review and merged pull request go to the Server sessions", kinds.atSessions.filter((l) => l.includes("10:43-10:45") || l.includes("16:17-16:19")), [
  "D session 10:43-10:45: 10:44 review",
  "D session 16:17-16:19: 16:18 pull_request_merged",
]);
check("review and merge are in no suggestion", [has(kinds.own, "10:44 review"), has(kinds.own, "16:18 pull_request_merged")], [false, false]);
await loadTime(page);
await sessionItem(page, "review").screenshot({ path: `${out}/c2-server-review.png` });
await sessionItem(page, "merge").screenshot({ path: `${out}/c2-server-merge.png` });

// Gap question with a GitHub moment as its edge
const block = page.getByRole("listitem", { name: /^Suggested from your activity/ }).filter({ hasText: "09:32" }).first();
await block.getByRole("button", { name: "Change" }).click();
await block.getByLabel("Project").selectOption({ label: "Website · Acme" });
await block.getByLabel("Start").fill("20:00");
await block.getByLabel("End").fill("20:30");
await block.getByLabel("Note").fill("Evening hour");
await block.getByRole("button", { name: "Approve" }).click();
await expect(page.getByRole("listitem").filter({ hasText: "Evening hour" }).first()).toBeVisible();
const gapBefore = await show("Phase 5a: project remembered for acme/portal, a block approved as hour 20:00-20:30", page);
check("before: gap question ends at the 21:40 comment, which is a moment question", [has(gapBefore.own, "D gap 20:30-21:40"), has(gapBefore.own, "D question [21:40 comment]")], [true, true]);
await loadTime(page);
const gap = page.getByRole("listitem", { name: /^Did you work on this in between\?/ }).filter({ hasText: "20:30 to 21:40" });
await expect(gap).toBeVisible();
await shot(page, "c1-before-gap-and-question");

await works(page, 3342, server, "evening", today, "21:35", "21:45");
const gapAfter = await show("Phase 5b: Server works 21:35-21:45", page);
check("after: no gap question and no moment question", [has(gapAfter.own, "gap 20:30"), has(gapAfter.own, "21:40 comment")], [false, false]);
check("after: the comment is under the evening session", gapAfter.atSessions.filter((l) => l.includes("21:35")), ["D session 21:35-21:45: 21:40 comment"]);
check("19:30 agent commit that no session covers: unchanged (in neither list, as before)", [has(baseline.own, "19:30"), has(gapAfter.own, "19:30"), has(gapAfter.atSessions, "19:30")], [false, false, false]);
await loadTime(page);
await expect(gap).toHaveCount(0);
await expect(atGitHub(page, "evening")).toContainText("Login fails on Firefox");
await shot(page, "c1-after-comment-under-session");

const revoke = await page.request.delete(`/v1/profile/machines/${server.id}/token`, { headers: { origin: "http://localhost:3342" } });
say(`\nrevoke Server: HTTP ${revoke.status()}`);
const revoked = await show("Phase 6: Server revoked", page);
check("revoked machine: same moments under sessions", revoked.atSessions, gapAfter.atSessions);
check("revoked machine: same suggestions", revoked.own, gapAfter.own);
writeFileSync(`${out}/rest-answer.json`, JSON.stringify(revoked.body, null, 2));

// The list of sessions does not wait
let release;
const held = new Promise((resolve) => (release = resolve));
await page.route("**/v1/activity-suggestions?*", async (route) => { await held; await route.continue(); });
await page.goto("/time");
await expect(sessionItem(page, "morning")).toBeVisible();
await expect(page.getByRole("list", { name: "At GitHub while the agent worked" })).toHaveCount(0);
await sessionItem(page, "morning").scrollIntoViewIfNeeded();
const gifStart = Date.now();
await page.screenshot({ path: `${out}/c5-sessions-before-suggestions.png` });
const frames = [];
const frame = async () => { const path = `${out}/frame-${String(frames.length).padStart(2, "0")}.png`; await page.screenshot({ path }); frames.push(path); };
for (let i = 0; i < 6; i++) { await frame(); await page.waitForTimeout(250); }
release();
await expect(atGitHub(page, "morning")).toBeVisible();
for (let i = 0; i < 8; i++) { await frame(); await page.waitForTimeout(250); }
await page.screenshot({ path: `${out}/c5-sessions-after-suggestions.png` });
say("PASS page: sessions are shown while the suggestions request is held; the GitHub lists appear after it answers");
results.push(true);
await page.unrouteAll();

// MCP
const consent = await openConsent(page, "http://localhost:3342", "Verifier");
const client = await allowAndConnect(page, consent);
const called = await client.callTool({ name: "list_activity_suggestions", arguments: { date: today, timeZone } });
const text = called.content.map((c) => c.text).join("\n");
say(`\n## MCP list_activity_suggestions\n${text}`);
check("MCP: structured sessionMoments equals REST", called.structuredContent?.sessionMoments, revoked.body.sessionMoments);
check("MCP: text names each session", revoked.body.sessionMoments.every((s) => text.includes(`agent session ${s.sessionId}`)), true);
await client.close();
await context.close();

// Server without GitHub
const bare = await open("http://localhost:3343");
const machine = await addMachine(bare.page, "Laptop", true);
await works(bare.page, 3343, machine, "no-github", today, "09:00", "10:00");
const none = await answer(bare.page);
say(`\n## Without GitHub connected\nGET /v1/activity-suggestions: HTTP ${none.status} ${JSON.stringify(none.body).slice(0, 700)}`);
check("without GitHub: no session moments", none.body.sessionMoments ?? [], []);
await loadTime(bare.page);
await expect(sessionItem(bare.page, "no-github")).toBeVisible();
check("without GitHub: session shows, without a list", await bare.page.getByRole("list", { name: "At GitHub while the agent worked" }).count(), 0);
await shot(bare.page, "c6-no-github");
await bare.context.close();
await browser.close();

say(`\n${results.filter(Boolean).length} of ${results.length} checks passed`);
writeFileSync(`${out}/browser-checks.txt`, `${log.join("\n")}\n`);
