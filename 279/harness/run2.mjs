import { chromium } from "/home/worker/work/huygen/279/apps/web/node_modules/@playwright/test/index.mjs";
import { createHmac, randomUUID } from "node:crypto";
import { readdirSync, readFileSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const H = "/home/worker/tmp/claude-1001/s/449542107930/scratchpad/h";
const OUT = join(H, "out");
const BASE = "http://localhost:3300";
const STRIPE = "http://localhost:4010";
const results = {};
const log = (m) => console.log(m);
const password = "correct horse battery";

function mailTo(address) {
  const dir = join(H, "outbox");
  return readdirSync(dir).map((f) => readFileSync(join(dir, f), "utf8")).filter((r) => new RegExp(`^To: .*${address}`, "m").test(r));
}
function decode(raw) {
  return raw.replace(/=\r?\n/g, "").replace(/=([0-9A-F]{2})/g, (_, h) => String.fromCharCode(parseInt(h, 16)));
}
async function linkFrom(address, re) {
  for (let i = 0; i < 40; i++) {
    const m = mailTo(address).map((r) => re.exec(decode(r))?.[0]).filter(Boolean).at(-1);
    if (m) return m;
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error("no mail for " + address);
}
async function webhook(event) {
  const body = JSON.stringify(event);
  const t = Math.floor(Date.now() / 1000);
  const sig = createHmac("sha256", "whsec_verify").update(`${t}.${body}`).digest("hex");
  const r = await fetch(`${BASE}/webhooks/stripe`, { method: "POST", headers: { "content-type": "application/json", "stripe-signature": `t=${t},v1=${sig}` }, body });
  return r.status;
}
async function setSub(s) {
  await fetch(`${STRIPE}/__set`, { method: "POST", body: JSON.stringify(s) });
}
const inDays = (d) => Math.floor(Date.now() / 1000) + d * 86400;

const browser = await chromium.launch();
async function newContext(name, locale = "en-US") {
  return browser.newContext({ locale, viewport: { width: 1100, height: 760 }, recordVideo: { dir: join(OUT, "video-" + name), size: { width: 1100, height: 760 } } });
}
async function shot(page, name) {
  await page.screenshot({ path: join(OUT, name + ".png") });
}
async function signUp(page, name, email) {
  await page.goto(BASE + "/sign-up");
  await page.getByLabel("Your name").fill(name);
  await page.getByLabel("Email address").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("checkbox", { name: "I agree to the terms and the privacy statement." }).check();
  await page.getByRole("button", { name: "Sign up" }).click();
  await page.getByText("We sent you an email").waitFor();
  await page.goto(await linkFrom(email, /http:\/\/localhost:\d+\/confirm-email\/[\w.-]+/));
  await page.getByRole("button", { name: "Confirm and sign in" }).click();
  await page.waitForURL("**/time");
}
async function joinAs(ownerPage, browserCtxName, name, role) {
  const email = `${randomUUID()}@example.com`;
  const r = await ownerPage.request.post(BASE + "/v1/team/invitations", { data: { email, role } });
  if (r.status() >= 300) throw new Error("invite " + r.status() + await r.text());
  const ctx = await newContext(browserCtxName);
  const page = await ctx.newPage();
  await page.goto(await linkFrom(email, /http:\/\/localhost:\d+\/invitations\/[\w-]+/));
  await page.getByLabel("Your name").fill(name);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("checkbox", { name: "I agree to the terms and the privacy statement." }).check();
  await page.getByRole("button", { name: "Join the workspace" }).click();
  await page.waitForURL("**/time");
  return { ctx, page, email };
}
const record = (k, ok, note) => { results[k] = { ok, note }; log(`${ok ? "PASS" : "FAIL"} ${k}: ${note}`); };

const ownerCtx = await newContext("owner");
const owner = await ownerCtx.newPage();
const ownerEmail = `${randomUUID()}@example.com`;
await signUp(owner, "Ada Lovelace", ownerEmail);
const session = await (await owner.request.get(BASE + "/v1/session")).json();
const workspaceId = session.workspaceId;
log("workspace " + workspaceId + " role " + session.role);


const ui = {};
async function load(page, path) { const r = await page.goto(BASE + path); return r.status(); }
const portalBtn = (p) => p.getByRole("button", { name: "Manage the subscription" });
const post = (p) => p.request.post(BASE + "/v1/workspace/plan/portal");
const planOf = async (p) => (await p.request.get(BASE + "/v1/workspace/plan")).json();

await load(owner, "/settings/plan");
await shot(owner, "00-plan-no-subscription");
const noPay = await post(owner);
log("portal without subscription: " + noPay.status());

const sub = { id: "sub_" + randomUUID().slice(0,8), customer: "cus_verify1", status: "active", workspaceId, quantity: 1, periodEnd: inDays(30) };
await setSub(sub);
log("checkout.completed webhook " + await webhook({ id: "evt_" + randomUUID(), type: "checkout.session.completed", data: { object: { mode: "subscription", subscription: sub.id, client_reference_id: workspaceId } } }));
ui.planPageWithSubscription = await load(owner, "/settings/plan");
await shot(owner, "01-plan-page-with-subscription-owner");
log("owner /settings/plan with active subscription: http " + ui.planPageWithSubscription);

const admin = await joinAs(owner, "admin", "Grace Hopper", "admin");
const member = await joinAs(owner, "member", "Alan Turing", "member");

// C1
{
  const o = await post(owner);
  const body = await o.json().catch(() => ({}));
  const calls = await (await fetch(STRIPE + "/__calls")).json();
  const a = await post(admin.page), m = await post(member.page);
  log(`C1 owner API ${o.status()} url=${body.url} ; admin ${a.status()} member ${m.status()} ; stripe calls ${JSON.stringify(calls)}`);
  const adminStatus = await load(admin.page, "/settings/plan"); await shot(admin.page, "02-admin-plan-page");
  const adminBtn = await portalBtn(admin.page).count();
  const btnVisible = await portalBtn(owner).isVisible().catch(() => false);
  const apiOk = o.status() === 200 && calls.at(-1)?.return_url === BASE + "/settings/plan" && calls.at(-1)?.customer === "cus_verify1" && a.status() === 403 && m.status() === 403 && noPay.status() === 409;
  results.c1 = { apiOk, ownerStatus: o.status(), adminStatus: a.status(), memberStatus: m.status(), returnUrl: calls.at(-1)?.return_url, ownerPlanPageHttp: ui.planPageWithSubscription, ownerButtonVisible: btnVisible, adminPlanHttp: adminStatus, adminButton: adminBtn };
  record("c1_owner_only_portal", apiOk && btnVisible, `API ok=${apiOk} (owner 200, return_url ${calls.at(-1)?.return_url}, admin 403, member 403, never paid 409); UI: owner plan page http ${ui.planPageWithSubscription}, 'Manage the subscription' button visible=${btnVisible}`);
}

// C2
{
  await setSub({ ...sub, status: "past_due" });
  const st = await webhook({ id: "evt_" + randomUUID(), type: "invoice.payment_failed", data: { object: { id: "in_verify", object: "invoice", parent: { type: "subscription_details", subscription_details: { subscription: sub.id, metadata: { workspace_id: workspaceId } } } } } });
  const p = await planOf(owner);
  const ownerHttp = await load(owner, "/time"); await shot(owner, "03-past-due-owner-time-page");
  const alerts = await owner.getByRole("alert").count();
  const planHttp = await load(owner, "/settings/plan"); await shot(owner, "04-past-due-owner-plan-page");
  const adminHttp = await load(admin.page, "/time"); await shot(admin.page, "05-past-due-admin-time-page");
  const memberHttp = await load(member.page, "/time");
  const ownerTime2 = await load(owner, "/time/week").catch(() => 0);
  log(`C2 webhook ${st}; plan=${p.plan} status=${p.subscription?.status}; owner /time http ${ownerHttp} alerts ${alerts}; owner plan http ${planHttp}; admin /time ${adminHttp}; member /time ${memberHttp}`);
  results.c2 = { webhook: st, plan: p.plan, status: p.subscription?.status, ownerTimeHttp: ownerHttp, alerts, ownerPlanHttp: planHttp, adminTimeHttp: adminHttp, memberTimeHttp: memberHttp };
  record("c2_past_due_notice", st === 200 && p.plan === "paid" && p.subscription?.status === "past_due" && ownerHttp === 200 && alerts === 1,
    `webhook ${st}; API plan=${p.plan} status=${p.subscription?.status}; UI: owner /time http ${ownerHttp}, notices ${alerts}`);
}

// C3
{
  const end = inDays(20);
  await setSub({ ...sub, status: "active", cancelAtPeriodEnd: true, cancelAt: end, periodEnd: inDays(20) });
  const st = await webhook({ id: "evt_" + randomUUID(), type: "customer.subscription.updated", data: { object: { id: sub.id, metadata: { workspace_id: workspaceId } } } });
  const p = await planOf(owner);
  const http = await load(owner, "/settings/plan"); await shot(owner, "06-cancel-at-period-end-owner-plan-page");
  const text = http === 200 ? await owner.locator("main").innerText() : "";
  await setSub({ ...sub, status: "canceled", cancelAt: end });
  const st2 = await webhook({ id: "evt_" + randomUUID(), type: "customer.subscription.deleted", data: { object: { id: sub.id, metadata: { workspace_id: workspaceId } } } });
  const after = await planOf(owner);
  const http2 = await load(owner, "/settings/plan"); await shot(owner, "07-after-deletion-owner-plan-page");
  const text2 = http2 === 200 ? await owner.locator("main").innerText() : "";
  log(`C3 webhook ${st}/${st2}; API cancelAt=${p.subscription?.cancelAt} plan=${p.plan}; UI http ${http}; after delete API plan=${after.plan} sub=${JSON.stringify(after.subscription)} UI http ${http2}: ${text2.replace(/\n/g, " | ")}`);
  results.c3 = { webhooks: [st, st2], cancelAtApi: p.subscription?.cancelAt, expected: new Date(end * 1000).toISOString(), planPageHttp: http, planText: text, afterPlan: after.plan, afterSub: after.subscription, afterPageHttp: http2, afterText: text2 };
  record("c3_cancel_date_and_fallback", http === 200 && /ends on/.test(text) && after.plan === "free",
    `API cancelAt=${p.subscription?.cancelAt}, after deletion plan=${after.plan}; UI plan page with cancelling subscription http ${http}`);
}

// C4
{
  const sub2 = { id: "sub_" + randomUUID().slice(0,8), customer: "cus_verify2", status: "active", workspaceId, quantity: 2, periodEnd: inDays(30) };
  await setSub(sub2);
  await webhook({ id: "evt_" + randomUUID(), type: "checkout.session.completed", data: { object: { mode: "subscription", subscription: sub2.id, client_reference_id: workspaceId } } });
  const team = await (await owner.request.get(BASE + "/v1/team")).json();
  const list = Array.isArray(team) ? team : team.members;
  const target = list.find((x) => x.email === admin.email);
  let tr = await owner.request.fetch(BASE + "/v1/team/ownership", { method: "PUT", data: { userId: target.userId } });
  if (tr.status() === 404 || tr.status() === 405) tr = await owner.request.fetch(BASE + "/v1/team/ownership", { method: "POST", data: { userId: target.userId } });
  const newOwnerSession = await (await admin.page.request.get(BASE + "/v1/session")).json();
  const np = await post(admin.page); const nbody = await np.json().catch(() => ({}));
  const calls = await (await fetch(STRIPE + "/__calls")).json();
  const former = await post(owner);
  const adminHttp = await load(admin.page, "/settings/plan"); await shot(admin.page, "08-new-owner-plan-page");
  const btn = await portalBtn(admin.page).isVisible().catch(() => false);
  log(`C4 transfer ${tr.status()}; new owner role ${newOwnerSession.role}; portal API ${np.status()} url=${nbody.url} lastcall=${JSON.stringify(calls.at(-1))}; former owner portal ${former.status()}; new owner plan page http ${adminHttp} button=${btn}`);
  results.c4 = { transfer: tr.status(), newRole: newOwnerSession.role, portalStatus: np.status(), customer: calls.at(-1)?.customer, returnUrl: calls.at(-1)?.return_url, formerStatus: former.status(), planPageHttp: adminHttp, button: btn };
  record("c4_new_owner_portal", tr.status() < 300 && np.status() === 200 && calls.at(-1)?.customer === "cus_verify2" && former.status() === 403 && btn,
    `API: transfer ${tr.status()}, new owner portal ${np.status()} for ${calls.at(-1)?.customer}, former owner ${former.status()}; UI: plan page http ${adminHttp}, button visible=${btn}`);
}

writeFileSync(join(OUT, "results.json"), JSON.stringify(results, null, 2));
await ownerCtx.close(); await admin.ctx.close(); await member.ctx.close();
await browser.close();
