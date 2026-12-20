import { createRequire } from "node:module";
import { createHmac, randomUUID } from "node:crypto";
import { readdir, readFile, writeFile, mkdir, rm } from "node:fs/promises";
import { join } from "node:path";
const require = createRequire("/home/worker/work/huygen/277/apps/web/package.json");
const { chromium } = require("@playwright/test");
const S = "/home/worker/tmp/claude-1001/s/975120505135/scratchpad";
const OUT = `${S}/out`;
const APP = "http://localhost:3611", PLAIN = "http://localhost:3612", STRIPE = "http://localhost:4010";
const SECRET = "whsec_local";
const fixture = JSON.parse(await readFile("/home/worker/work/huygen/277/packages/api/test/stripe/subscription.json", "utf8"));
await rm(OUT, { recursive: true, force: true }); await mkdir(OUT, { recursive: true });
const results = [];
function check(criterion, name, ok, detail = "") { results.push({ criterion, name, ok: Boolean(ok), detail: String(detail) }); console.log(ok ? "PASS" : "FAIL", criterion, "|", name, detail ? `| ${detail}` : ""); }
const password = "correct horse battery";
const RUN = randomUUID().slice(0, 8);
const SUB = `sub_verify_${RUN}`;

async function emailsTo(address) {
  const files = await readdir(`${S}/outbox`).catch(() => []);
  const raws = await Promise.all(files.map((f) => readFile(join(`${S}/outbox`, f), "utf8")));
  return raws.filter((r) => new RegExp(`^To: .*${address}`, "m").test(r)).map((raw) => {
    const m = /Content-Type: text\/plain; charset=utf-8\r?\nContent-Transfer-Encoding: quoted-printable\r?\n\r?\n([\s\S]*?)\r?\n----/.exec(raw);
    const enc = m ? m[1] : raw;
    return enc.replace(/=\r?\n/g, "").replace(/=([0-9A-F]{2})/g, (_, h) => String.fromCharCode(parseInt(h, 16)));
  });
}
async function waitFor(fn, ms = 15000) { const end = Date.now() + ms; for (;;) { const v = await fn(); if (v) return v; if (Date.now() > end) throw new Error("timeout"); await new Promise((r) => setTimeout(r, 200)); } }
const log = async () => (await fetch(`${STRIPE}/__log`)).json();
const setSubscription = (s) => fetch(`${STRIPE}/__subscription`, { method: "POST", body: JSON.stringify(s) });

function signed(body, secret = SECRET, age = 0) { const t = Math.floor(Date.now() / 1000) - age; return `t=${t},v1=${createHmac("sha256", secret).update(`${t}.${body}`).digest("hex")}`; }
async function deliver(base, event, { secret = SECRET, header, age = 0 } = {}) {
  const body = JSON.stringify({ ...event, id: `${event.id}_${RUN}` });
  const headers = { "content-type": "application/json" };
  const sig = header === undefined ? signed(body, secret, age) : header;
  if (sig !== null) headers["stripe-signature"] = sig;
  return (await fetch(`${base}/webhooks/stripe`, { method: "POST", headers, body })).status;
}

const browser = await chromium.launch();
const videoDir = `${OUT}/video`;
const newContext = (opts = {}) => browser.newContext({ viewport: { width: 1100, height: 760 }, recordVideo: { dir: videoDir, size: { width: 1100, height: 760 } }, ...opts });

async function signUp(page, email) {
  await page.goto(`${APP}/sign-up`);
  await page.getByLabel("Your name").fill("Ada Lovelace");
  await page.getByLabel("Email address").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("checkbox", { name: "I agree to the terms and the privacy statement." }).check();
  await page.getByRole("button", { name: "Sign up" }).click();
  const link = await waitFor(async () => (await emailsTo(email)).map((t) => /http:\/\/localhost:\d+\/confirm-email\/[\w.-]+/.exec(t)?.[0]).filter(Boolean).at(-1));
  await page.goto(link);
  await page.getByRole("button", { name: "Confirm and sign in" }).click();
  await page.waitForURL(`${APP}/time`);
}
async function joinWorkspace(owner, name, role) {
  const address = `${randomUUID()}@example.com`;
  await owner.goto(`${APP}/settings/team`);
  const invite = owner.getByRole("form", { name: "Invite a colleague" });
  await invite.getByLabel("Email address").fill(address);
  await invite.getByLabel("Role").selectOption(role);
  await invite.getByRole("button", { name: "Send invitation" }).click();
  await invite.getByRole("status").waitFor();
  const link = await waitFor(async () => (await emailsTo(address)).map((t) => /http:\/\/localhost:\d+\/invitations\/[\w-]+/.exec(t)?.[0]).find(Boolean));
  const ctx = await newContext();
  const page = await ctx.newPage();
  await page.goto(link);
  await page.getByLabel("Your name").fill(name);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("checkbox", { name: "I agree to the terms and the privacy statement." }).check();
  await page.getByRole("button", { name: "Join the workspace" }).click();
  await page.waitForURL(`${APP}/time`);
  return { ctx, page };
}
const shot = (page, name) => page.screenshot({ path: `${OUT}/${name}.png` });
const mainText = (page) => page.locator("main").innerText();

const ownerCtx = await newContext();
const owner = await ownerCtx.newPage();
const ownerEmail = `${randomUUID()}@example.com`;
await signUp(owner, ownerEmail);
const admin = await joinWorkspace(owner, "Grace Hopper", "admin");
const member = await joinWorkspace(owner, "Alan Turing", "member");
const workspaceId = (await (await owner.request.get(`${APP}/v1/session`)).json()).workspaceId;
check("setup", "workspace with owner, admin and member", Boolean(workspaceId), workspaceId ? "ok" : "no workspace id");

// criterion 1: only the owner
await owner.goto(`${APP}/settings/plan`);
await owner.getByRole("button", { name: "Pay yearly" }).waitFor();
await shot(owner, "01-owner-plan-before-checkout");
const ownerButtons = await owner.getByRole("button", { name: /^Pay / }).allInnerTexts();
check("1 only owner", "owner sees Pay monthly and Pay yearly", ownerButtons.join() === "Pay monthly,Pay yearly", ownerButtons.join());
await admin.page.goto(`${APP}/settings/plan`);
await admin.page.getByText("Paid plan").waitFor();
await shot(admin.page, "02-admin-plan-before-checkout");
check("1 only owner", "admin sees the plan but no pay buttons", (await admin.page.getByRole("button", { name: /^Pay / }).count()) === 0, (await mainText(admin.page)).replace(/\n+/g, " | "));
await member.page.goto(`${APP}/settings/plan`);
await member.page.getByText("Only the owner and admins see the plan.").waitFor();
await shot(member.page, "03-member-plan");
check("1 only owner", "member is told only owner and admins see the plan", true);
const post = (ctx, body) => ctx.request.post(`${APP}/v1/workspace/plan/checkout`, { data: body });
const a = await post(admin.ctx, { interval: "year" }); check("1 only owner", "admin POST checkout refused", a.status() === 403, `${a.status()} ${await a.text()}`);
const m = await post(member.ctx, { interval: "year" }); check("1 only owner", "member POST checkout refused", m.status() === 403, `${m.status()} ${await m.text()}`);
const anon = await fetch(`${APP}/v1/workspace/plan/checkout`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ interval: "year" }) }); check("1 only owner", "no session refused", anon.status === 401, anon.status);
check("1 only owner", "refused calls did not reach Stripe", (await log()).sessions.length === 0);

// reading the plan does not call Stripe (criterion 2, measured)
const before = (await log()).requests.length;
for (const p of [owner, admin.page, member.page]) { await p.goto(`${APP}/settings/plan`); await p.reload(); }
await owner.request.get(`${APP}/v1/workspace/plan`); await admin.ctx.request.get(`${APP}/v1/workspace/plan`);
const after = (await log()).requests.length;
check("2 port", "reading the plan (pages and GET /v1/workspace/plan, 8 reads) made no request to Stripe", before === after, `requests before ${before}, after ${after}`);

// checkout
await owner.goto(`${APP}/settings/plan`);
await owner.getByRole("button", { name: "Pay yearly" }).click();
await owner.waitForURL(/localhost:4010\/pay\//);
const { sessions } = await log();
const f = sessions[0]?.form ?? {};
check("1 checkout session", "one session created, with an API key", sessions.length === 1 && sessions[0].authorization === "present");
check("1 checkout session", "mode=subscription", f.mode === "subscription", f.mode);
check("1 checkout session", "managed_payments[enabled]=true", f["managed_payments[enabled]"] === "true");
check("1 checkout session", "chosen price (yearly)", f["line_items[0][price]"] === "price_yearly", f["line_items[0][price]"]);
check("1 checkout session", "quantity = active members incl. owner (3)", f["line_items[0][quantity]"] === "3", f["line_items[0][quantity]"]);
check("1 checkout session", "success_url returns to the plan page", f.success_url === `${APP}/settings/plan?checkout=completed`, f.success_url);
check("1 checkout session", "cancel_url returns to the plan page", f.cancel_url === `${APP}/settings/plan`, f.cancel_url);
check("1 checkout session", "workspace id as client_reference_id and subscription metadata", f.client_reference_id === workspaceId && f["subscription_data[metadata][workspace_id]"] === workspaceId);
const trialEnd = Number(f["subscription_data[trial_end]"]);
check("PR extra", "trial_end set to the end of the free access (30 days left)", trialEnd > Date.now() / 1000 + 28 * 86400 && trialEnd < Date.now() / 1000 + 31 * 86400, new Date(trialEnd * 1000).toISOString());
const formView = await ownerCtx.newPage();
await formView.setContent(`<body style="font:14px monospace;padding:24px"><h2>Form sent to POST /v1/checkout/sessions (nep-Stripe log)</h2><pre>${Object.entries(f).map(([k, v]) => `${k} = ${v}`).join("\n")}</pre></body>`);
await shot(formView, "04-checkout-session-form"); await formView.close();
await shot(owner, "04b-checkout-page-standin");

// subscription state held at "Stripe"
function subscriptionOf({ id = SUB, status = "trialing", interval = "year", quantity = 3, periodEnd = trialEnd }) {
  const s = JSON.parse(JSON.stringify(fixture));
  s.id = id; s.status = status; s.metadata.workspace_id = workspaceId;
  const item = s.items.data[0]; item.quantity = quantity; item.current_period_end = periodEnd; item.subscription = id;
  item.price.recurring.interval = interval;
  const amount = interval === "year" ? 9000 : 900; item.price.unit_amount = amount;
  item.price.currency_options.eur.unit_amount = amount; item.price.currency_options.usd.unit_amount = amount;
  return s;
}
const eventOf = (id, type, object) => ({ id, object: "event", type, created: Math.floor(Date.now() / 1000), data: { object }, livemode: false });
const completed = (eid) => eventOf(eid, "checkout.session.completed", { id: "cs_test_1", object: "checkout.session", mode: "subscription", status: "complete", payment_status: "paid", client_reference_id: workspaceId, customer: "cus_Rverify", subscription: SUB });
const planOf = async () => (await owner.request.get(`${APP}/v1/workspace/plan`)).json();

// criterion 3: signature
await setSubscription(subscriptionOf({}));
const bad = [
  ["wrong secret", await deliver(APP, completed("evt_bad_1"), { secret: "whsec_other" })],
  ["garbled header", await deliver(APP, completed("evt_bad_2"), { header: "nonsense" })],
  ["no header", await deliver(APP, completed("evt_bad_3"), { header: null })],
  ["stale timestamp, otherwise valid signature", await deliver(APP, completed("evt_bad_4"), { age: 3600 })],
];
for (const [name, status] of bad) check("3 webhook", `invalid signature (${name}) answers 400`, status === 400, status);
check("3 webhook", "invalid signatures changed nothing", (await planOf()).subscription === null);
await owner.goto(f.success_url);
await owner.getByRole("status").waitFor();
const noticeText = await owner.getByRole("status").innerText();
await shot(owner, "04c-back-from-checkout-before-webhook");
check("4 plan page", "back from checkout before the webhook: owner is told the paid plan shows once Stripe confirms", /Thank you for paying\. The paid plan shows here as soon as Stripe confirms the payment/.test(noticeText), noticeText);
const readsBefore = (await log()).reads.length;
const okStatus = await deliver(APP, completed("evt_completed_1"));
check("3 webhook", "valid checkout.session.completed answers 200", okStatus === 200, okStatus);
const p1 = await planOf();
console.log("plan after completed:", JSON.stringify(p1));
check("3 webhook", "subscription id, status, interval, quantity, period end and price stored", p1.subscription && p1.subscription.status === "trialing" && p1.subscription.interval === "year" && p1.subscription.quantity === 3 && p1.subscription.pricePerMember?.amount === 9000, JSON.stringify(p1.subscription));
check("3 webhook", "the handler read the subscription from Stripe with currency_options expanded", (await log()).reads.length === readsBefore + 1 && (await log()).reads.at(-1).expand.includes("items.data.price.currency_options"));

// criterion 4: plan page
await owner.goto(f.success_url);
await owner.waitForLoadState("networkidle");
await shot(owner, "05a-owner-back-from-checkout-after-webhook");
await owner.goto(`${APP}/settings/plan`);
await owner.getByText(/per member per year/).waitFor();
await shot(owner, "05-owner-plan-after-checkout");
const ownerText = await mainText(owner);
check("4 plan page", "owner: paid plan", /Paid plan/.test(ownerText));
check("4 plan page", "owner: interval and price", /€90\.00 per member per year, plus tax\./.test(ownerText), ownerText.match(/.*per member.*/)?.[0]);
check("4 plan page", "owner: members that count", /3 members count, owner included\./.test(ownerText), ownerText.match(/.*members count.*/)?.[0]);
check("4 plan page", "owner: next payment date", /Next payment on \d{1,2} \w+ \d{4}\./.test(ownerText), ownerText.match(/Next payment.*/)?.[0]);
check("4 plan page", "owner: no pay buttons any more", (await owner.getByRole("button", { name: /^Pay / }).count()) === 0);
await admin.page.goto(`${APP}/settings/plan`);
await admin.page.getByText("Paid plan").waitFor();
await shot(admin.page, "06-admin-plan-after-checkout");
const adminText = await mainText(admin.page);
check("4 plan page", "admin sees the plan only (no interval, price, members or next payment)", !/per member|members count|Next payment/.test(adminText), adminText.replace(/\n+/g, " | "));
const adminApi = await (await admin.ctx.request.get(`${APP}/v1/workspace/plan`)).json();
check("4 plan page", "API: subscription is null for admin, an object for owner", adminApi.subscription === null && (await planOf()).subscription !== null);
await writeFile(`${OUT}/plan-api-owner.json`, JSON.stringify(await planOf(), null, 2));
await writeFile(`${OUT}/plan-api-admin.json`, JSON.stringify(adminApi, null, 2));
const second = await post(ownerCtx, { interval: "month" });
check("PR extra", "second checkout while paying is refused with 409", second.status() === 409, `${second.status()} ${await second.text()}`);

// criterion 7: Dutch + dashes
const nlCtx = await newContext({ locale: "nl-NL", storageState: await ownerCtx.storageState() });
const nl = await nlCtx.newPage();
await nl.goto(`${APP}/settings/plan`);
await nl.getByText(/per lid per jaar/).waitFor();
await shot(nl, "07-owner-plan-dutch");
const nlText = await mainText(nl);
check("7 texts", "Dutch: paid plan", /Betaald abonnement/.test(nlText));
check("7 texts", "Dutch: price", /€\s?90,00 per lid per jaar, exclusief belasting\./.test(nlText), nlText.match(/.*per lid.*/)?.[0]);
check("7 texts", "Dutch: members", /3 leden tellen mee, de eigenaar inbegrepen\./.test(nlText), nlText.match(/.*leden tellen.*/)?.[0]);
check("7 texts", "Dutch: next payment", /Volgende betaling op \d{1,2} \w+ \d{4}\./.test(nlText), nlText.match(/Volgende betaling.*/)?.[0]);
const dash = /[\u2013\u2014]/;
await owner.goto(`${APP}/settings/plan`); await owner.getByText(/per member per year/).waitFor();
check("7 texts", "no en or em dash on the English plan page (owner)", !dash.test(await owner.locator("body").innerText()));
check("7 texts", "no en or em dash on the Dutch plan page (owner)", !dash.test(await nl.locator("body").innerText()));
check("7 texts", "no dash in the checkout-completed notice", !dash.test(noticeText), noticeText);
await owner.goto(`${APP}/settings/plan`);
await nlCtx.close();

// criterion 3 continued: updates, repeat, concurrency, deletion
await setSubscription(subscriptionOf({ quantity: 5 }));
const upd = (eid, s) => eventOf(eid, "customer.subscription.updated", s);
check("3 webhook", "subscription.updated answers 200", (await deliver(APP, upd("evt_upd_1", subscriptionOf({ quantity: 5 })))) === 200);
check("3 webhook", "update followed: quantity 5", (await planOf()).subscription?.quantity === 5, (await planOf()).subscription?.quantity);
await owner.reload(); await owner.getByText(/5 members count/).waitFor(); await shot(owner, "08-owner-plan-after-update-quantity-5");
await setSubscription(subscriptionOf({ quantity: 9 }));
const readsRepeat = (await log()).reads.length;
check("3 webhook", "repeated event id answers 200", (await deliver(APP, upd("evt_upd_1", subscriptionOf({ quantity: 9 })))) === 200);
check("3 webhook", "repeated event ignored: still 5 and Stripe not read again", (await planOf()).subscription?.quantity === 5 && (await log()).reads.length === readsRepeat, `reads ${readsRepeat} -> ${(await log()).reads.length}`);
await deliver(APP, upd("evt_upd_2", subscriptionOf({ quantity: 9 })));
check("3 webhook", "a new event id picks up the new state (9)", (await planOf()).subscription?.quantity === 9);
await setSubscription(subscriptionOf({ quantity: 9, status: "past_due" }));
await deliver(APP, upd("evt_upd_3b", subscriptionOf({ quantity: 9, status: "past_due" })));
check("3 webhook", "status past_due followed", (await planOf()).subscription?.status === "past_due", (await planOf()).subscription?.status);
// concurrency (fix in c657f5d)
await setSubscription(subscriptionOf({ quantity: 6, status: "active" }));
await fetch(`${STRIPE}/__delay?ms=1500`);
const readsNow = (await log()).reads.length;
const first = deliver(APP, upd("evt_par_1", subscriptionOf({ quantity: 6, status: "active" })));
await waitFor(async () => (await log()).reads.length > readsNow, 5000);
await setSubscription(subscriptionOf({ quantity: 7, status: "active" }));
const secondDelivery = deliver(APP, upd("evt_par_2", subscriptionOf({ quantity: 7, status: "active" })));
const both = await Promise.all([first, secondDelivery]);
check("3 webhook", "two events at once: both 200 and the newest state (7) wins", both.join() === "200,200" && (await planOf()).subscription?.quantity === 7, `${both} qty ${(await planOf()).subscription?.quantity}`);
await owner.reload(); await owner.getByText(/7 members count/).waitFor();
// deletion
await setSubscription(subscriptionOf({ quantity: 7, status: "canceled" }));
const del = eventOf("evt_del_1", "customer.subscription.deleted", subscriptionOf({ quantity: 7, status: "canceled" }));
check("3 webhook", "subscription.deleted answers 200", (await deliver(APP, del)) === 200);
const pDel = await planOf();
check("3 webhook", "deletion followed: no subscription on the plan any more", pDel.subscription === null || pDel.subscription?.status === "canceled", JSON.stringify(pDel));
await owner.reload(); await new Promise((r) => setTimeout(r, 800)); await shot(owner, "09-owner-plan-after-deletion");
await writeFile(`${OUT}/plan-api-after-deletion.json`, JSON.stringify(pDel, null, 2));
await writeFile(`${OUT}/plan-page-after-deletion.txt`, await mainText(owner));

// criterion 5: no billing
const plainStatus = await deliver(PLAIN, completed("evt_plain_1"));
check("5 no billing", "POST /webhooks/stripe on an instance without the STRIPE_ variables answers 404", plainStatus === 404, plainStatus);
const plainGet = await fetch(`${PLAIN}/webhooks/stripe`, { method: "POST", body: "{}" });
check("5 no billing", "same with an unsigned body", plainGet.status === 404, plainGet.status);

await writeFile(`${OUT}/stripe-requests.json`, JSON.stringify(await log(), null, 2));
await writeFile(`${OUT}/results.json`, JSON.stringify(results, null, 2));
const owners = ownerCtx.pages()[0].video(); const adminV = admin.page.video(), memberV = member.page.video();
await Promise.all([ownerCtx.close(), admin.ctx.close(), member.ctx.close()]);
await owners.saveAs(`${OUT}/owner-session.webm`); await adminV.saveAs(`${OUT}/admin-session.webm`); await memberV.saveAs(`${OUT}/member-session.webm`);
await browser.close();
console.log(results.filter((r) => !r.ok).length ? "SOME FAILED" : "ALL PASSED", results.length);
