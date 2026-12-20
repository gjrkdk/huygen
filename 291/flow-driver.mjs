import { createRequire } from "node:module";
import { readdirSync, readFileSync, writeFileSync, appendFileSync, existsSync, rmSync, mkdirSync } from "node:fs";
const S = process.env.S;
const web = createRequire("/home/worker/work/huygen/291/apps/web/package.json");
const dbr = createRequire("/home/worker/work/huygen/291/packages/db/package.json");
const { chromium } = web("@playwright/test");
const postgres = dbr("postgres");
const sql = postgres(readFileSync(`${S}/dburl`, "utf8").trim());
const BASE = "http://localhost:3291";
const OUT = `${S}/out`;
const FAKE = `${S}/fake`;
rmSync(OUT, { recursive: true, force: true }); mkdirSync(OUT, { recursive: true });
rmSync(`${FAKE}/calls.log`, { force: true }); rmSync(`${FAKE}/google-down`, { force: true });
const log = [];
let failed = 0;
function check(name, ok, detail = "") { if (!ok) failed++; const line = `${ok ? "PASS" : "FAIL"}  ${name} ${detail}`; console.log(line); log.push(line); }
const calls = () => existsSync(`${FAKE}/calls.log`) ? readFileSync(`${FAKE}/calls.log`, "utf8").trim().split("\n").filter(Boolean) : [];
const revokes = () => calls().filter((l) => l.includes("/revoke"));
const password = "correct horse battery";
const browser = await chromium.launch();
const context = await browser.newContext({ baseURL: BASE, timezoneId: "Europe/Amsterdam", viewport: { width: 1100, height: 900 }, recordVideo: { dir: OUT, size: { width: 1100, height: 900 } } });
const page = await context.newPage();
page.setDefaultTimeout(90000); page.setDefaultNavigationTimeout(90000);
const shot = (name) => page.screenshot({ path: `${OUT}/${name}.png`, fullPage: true });

async function confirmLink(email) {
  for (let i = 0; i < 40; i++) {
    const dir = `${S}/outbox`;
    const files = existsSync(dir) ? readdirSync(dir) : [];
    for (const f of files.sort().reverse()) {
      const txt = readFileSync(`${dir}/${f}`, "utf8").replace(/=\r?\n/g, "").replace(/=([0-9A-F]{2})/g, (_, h) => String.fromCharCode(parseInt(h, 16)));
      if (txt.includes(email)) { const m = /http:\/\/localhost:\d+\/confirm-email\/[\w.-]+/.exec(txt); if (m) return m[0]; }
    }
    await page.waitForTimeout(500);
  }
  throw new Error("no confirm link");
}
async function signUp(email) {
  await context.clearCookies();
  await page.goto("/sign-up");
  await page.getByLabel("Your name").fill("Ada Lovelace");
  await page.getByLabel("Email address").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("checkbox", { name: "I agree to the terms and the privacy statement." }).check();
  await page.getByRole("button", { name: "Sign up" }).click();
  await Promise.race([page.getByText("We sent you an email").waitFor(), page.waitForURL("**/time")]);
  if (!page.url().endsWith("/time")) {
    await page.goto(await confirmLink(email));
    await page.getByRole("button", { name: "Confirm and sign in" }).click();
    await page.getByText("Signed in as").waitFor();
    await page.goto("/time");
  }
}
async function userId(email) { return (await sql`select id from users where email = ${email}`)[0].id; }
let n = 0;
async function grant(uid, providerId, refresh, access) {
  await sql`insert into accounts (id, account_id, provider_id, user_id, access_token, refresh_token, access_token_expires_at, scope) values (${`acc-${++n}-${uid}`}, ${`ext-${n}`}, ${providerId}, ${uid}, ${access}, ${refresh}, now() + interval '1 hour', 'calendar')`;
}
const stored = (uid, providerId) => sql`select access_token, refresh_token from accounts where user_id = ${uid} and provider_id = ${providerId}`;
const decisions = (uid) => sql`select calendar, event_id, decision from calendar_decisions where user_id = ${uid}`;
const cal = () => page.getByRole("region", { name: "Calendar" });

// ---------- Criterion 1: disconnect from the profile
const emailA = `a-${Date.now()}@example.com`;
await signUp(emailA);
const A = await userId(emailA);
await grant(A, "google-calendar", "refresh-g-cal", "access-g-cal");
await page.goto("/time");
const workshop = page.getByRole("listitem", { name: "Suggested from your calendar: Acme workshop" });
const standup = page.getByRole("listitem", { name: "Suggested from your calendar: Standup" });
await workshop.waitFor();
check("1a suggestions show while Google is connected", (await workshop.count()) === 1 && (await standup.count()) === 1);
await shot("01-suggestions-before-disconnect");
await standup.getByRole("button", { name: "Ignore" }).click();
await standup.waitFor({ state: "detached" });
check("1b an ignored event gives a stored decision", (await decisions(A)).length === 1, JSON.stringify(await decisions(A)));

await page.goto("/profile");
await cal().waitFor();
check("1c profile shows Google calendar Connected and a Disconnect button", (await cal().textContent()).includes("Google calendar: Connected") && (await cal().getByRole("button", { name: "Disconnect Google calendar" }).count()) === 1);
await cal().getByRole("button", { name: "Disconnect Microsoft calendar" }).count().then((c) => check("1c2 no Disconnect for Microsoft while not connected", c === 0));
await shot("02-profile-connected-with-disconnect-buttons");

writeFileSync(`${FAKE}/google-down`, "");
await cal().getByRole("button", { name: "Disconnect Google calendar" }).click();
await page.getByText("could not reach Google", { exact: false }).first().waitFor();
check("1d Google unreachable: still connected, error shown, tokens kept", (await cal().textContent()).includes("Google calendar: Connected") && (await stored(A, "google-calendar")).length === 1);
await shot("03-google-unreachable-stays-connected");
rmSync(`${FAKE}/google-down`);

const before = revokes().length;
await cal().getByRole("button", { name: "Disconnect Google calendar" }).click();
await cal().getByText("Google calendar: Not connected").waitFor();
const newRevokes = revokes().slice(before);
check("1e Google revoke called once with the refresh token", newRevokes.length === 1 && newRevokes[0].includes("token=refresh-g-cal") && newRevokes[0].endsWith("200"), newRevokes.join(" | "));
check("1f stored calendar tokens deleted", (await stored(A, "google-calendar")).length === 0);
check("1g profile shows Google calendar Not connected", (await cal().textContent()).includes("Google calendar: Not connected"));
check("1h decisions kept after disconnect", (await decisions(A)).length === 1);
await shot("04-profile-after-disconnect");
await page.goto("/time");
await page.waitForLoadState("networkidle");
check("1i no suggestions after disconnect", (await workshop.count()) === 0 && (await standup.count()) === 0);
await shot("05-time-no-suggestions-after-disconnect");

await grant(A, "google-calendar", "refresh-g-cal2", "access-g-cal2");
await page.goto("/time");
await workshop.waitFor();
check("1j after reconnecting, the ignored Standup stays hidden and the workshop shows", (await standup.count()) === 0 && (await workshop.count()) === 1);
await shot("06-reconnected-decisions-kept");

// Microsoft
await grant(A, "microsoft-calendar", "refresh-ms-cal", "access-ms-cal");
await page.goto("/profile");
await cal().getByText("Microsoft calendar: Connected").waitFor();
await shot("07-microsoft-connected");
const txt = await cal().textContent();
check("1k0 Microsoft text names both places to remove consent", txt.includes("account.live.com/consent/Manage") && txt.includes("myapps.microsoft.com"));
const callsBefore = calls().length;
await cal().getByRole("button", { name: "Disconnect Microsoft calendar" }).click();
await cal().getByText("Microsoft calendar: Not connected").waitFor();
check("1k Microsoft: tokens deleted, no revoke call to anyone", (await stored(A, "microsoft-calendar")).length === 0 && calls().slice(callsBefore).every((l) => !l.includes("/revoke")), calls().slice(callsBefore).join(" | "));
await shot("08-microsoft-disconnected");
// leave A with google calendar still connected: disconnect it too to end cleanly
// ---------- Criterion 2: delete account
const emailB = `b-${Date.now()}@example.com`;
await signUp(emailB);
const B = await userId(emailB);
await grant(B, "google-calendar", "refresh-g-calB", "access-g-calB");
await grant(B, "google", "refresh-g-signinB", "access-g-signinB");
await grant(B, "microsoft-calendar", "refresh-ms-B", "access-ms-B");
await page.goto("/time");
const standupB = page.getByRole("listitem", { name: "Suggested from your calendar: Standup" });
await standupB.waitFor();
await standupB.getByRole("button", { name: "Ignore" }).click();
await standupB.waitFor({ state: "detached" });
check("2-pre user B has a decision and three grants", (await decisions(B)).length === 1 && (await sql`select 1 from accounts where user_id = ${B} and provider_id in ('google','google-calendar','microsoft-calendar')`).length === 3);
await page.goto("/profile");
const del = page.getByRole("region", { name: "Delete your account" });
await del.getByRole("button", { name: "Delete your account" }).click();
await del.getByLabel(`Type ${emailB} to confirm`).fill(emailB);
await shot("09-delete-account-confirm");
const b0 = calls().length;
await del.getByRole("button", { name: "Delete for good" }).click();
await page.waitForURL(/\/sign-in$/);
await shot("10-after-account-deletion");
const bc = calls().slice(b0).filter((l) => l.includes("/revoke"));
check("2a every Google grant revoked on deletion (calendar and sign in)", bc.length === 2 && bc.some((l) => l.includes("token=refresh-g-calB")) && bc.some((l) => l.includes("token=refresh-g-signinB")), bc.join(" | "));
check("2b no Microsoft revoke on deletion", calls().slice(b0).every((l) => !l.includes("microsoft")), "");
check("2c user's decisions deleted", (await decisions(B)).length === 0);
check("2d every stored token of B deleted", (await sql`select 1 from accounts where user_id = ${B} and (access_token is not null or refresh_token is not null)`).length === 0);

// deletion while Google is down
const emailC = `c-${Date.now()}@example.com`;
await signUp(emailC);
const C = await userId(emailC);
await grant(C, "google-calendar", "refresh-g-calC", "access-g-calC");
await page.goto("/time");
const standupC = page.getByRole("listitem", { name: "Suggested from your calendar: Standup" });
await standupC.waitFor();
await standupC.getByRole("button", { name: "Ignore" }).click();
await standupC.waitFor({ state: "detached" });
writeFileSync(`${FAKE}/google-down`, "");
await page.goto("/profile");
const delC = page.getByRole("region", { name: "Delete your account" });
await delC.getByRole("button", { name: "Delete your account" }).click();
await delC.getByLabel(`Type ${emailC} to confirm`).fill(emailC);
const c0 = calls().length;
await delC.getByRole("button", { name: "Delete for good" }).click();
await page.waitForURL(/\/sign-in$/);
await shot("11-deleted-while-google-down");
rmSync(`${FAKE}/google-down`);
const cc = calls().slice(c0).filter((l) => l.includes("/revoke"));
check("2e deletion goes through while Google is unreachable (revoke attempted, decisions gone, tokens gone)", cc.length >= 1 && cc.every((l) => l.includes("UNREACHABLE")) && (await decisions(C)).length === 0 && (await sql`select 1 from accounts where user_id = ${C} and (access_token is not null or refresh_token is not null)`).length === 0, cc.join(" | "));
check("2f the account is gone (cannot sign in)", (await sql`select 1 from users where id = ${C} and email = ${emailC}`).length === 0);
const serverLog = readFileSync(`${S}/server.log`, "utf8");
check("2g failed revocation is logged by the server", serverLog.includes("A grant could not be revoked at its provider"));

// ---------- Criterion 3: privacy statement
for (const [lang, name] of [["en", "12-privacy-en"], ["nl", "13-privacy-nl"]]) {
  await page.goto(`/legal/${lang}/privacy`);
  await page.waitForLoadState("networkidle");
  const t = await page.locator("main").innerText();
  const ok = lang === "en"
    ? /Google and Microsoft account/i.test(t) && t.includes("API Services User Data Policy") && t.includes("Limited Use") && /not stored|do not store|does not store|not saved/i.test(t)
    : /Google/.test(t) && t.includes("API Services User Data Policy") && t.includes("Limited Use") && /Microsoft/.test(t);
  check(`3${lang === "en" ? "a" : "b"} ${lang.toUpperCase()} privacy: section, Limited Use, API Services User Data Policy`, ok);
  const h = page.getByRole("heading", { name: /Google (and|en) Microsoft/i }).first();
  if (await h.count()) await h.scrollIntoViewIfNeeded();
  await page.screenshot({ path: `${OUT}/${name}.png` });
}
writeFileSync(`${OUT}/flow-checks.log`, log.join("\n") + `\n${log.length - failed}/${log.length} checks passed\n`);
await context.close();
await browser.close();
await sql.end();
console.log(failed ? `FAILED ${failed}` : "ALL PASSED");
