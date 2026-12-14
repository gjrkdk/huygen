import { chromium, expect as baseExpect } from "/home/worker/work/huygen/164/apps/web/node_modules/@playwright/test/index.mjs";
import { writeFileSync } from "node:fs";
const expect = baseExpect.configure({ timeout: 20000 });
const BASE = "http://localhost:3297";
const OUT = "/home/worker/tmp/claude-1001/s/045708241210/scratchpad/ev/out";
const results = {};
const browser = await chromium.launch({ headless: true });
const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, baseURL: BASE,
  recordVideo: { dir: "/home/worker/tmp/claude-1001/s/045708241210/scratchpad/ev/video", size: { width: 1280, height: 900 } } });
const page = await context.newPage();
const shot = (n) => page.screenshot({ path: `${OUT}/${n}.png`, fullPage: true });
const email = `verifier-${Date.now()}@example.com`;
const password = "correct horse battery";

await page.goto("/sign-up");
await page.getByLabel("Email address").fill(email);
await page.getByLabel("Password").fill(password);
await page.getByRole("button", { name: "Sign up" }).click();
await expect(page).toHaveURL("/time");
await page.getByRole("link", { name: "Clients" }).click();
await page.getByLabel("Name").fill("Acme");
await page.getByLabel("Street").fill("Keizersgracht 1");
await page.getByLabel("Postal code").fill("1015 CJ");
await page.getByLabel("City").fill("Amsterdam");
await page.getByLabel("Country (ISO code)").fill("NL");
await page.getByRole("button", { name: "Add client" }).click();
await expect(page.getByRole("listitem").filter({ hasText: "Acme" })).toBeVisible();
await page.getByRole("link", { name: "Projects" }).click();
await page.getByLabel("Client").selectOption({ label: "Acme" });
await page.getByLabel("Name", { exact: true }).fill("Website");
await page.getByLabel("Hourly rate (EUR)").fill("100");
await page.getByRole("button", { name: "Add project" }).click();
await expect(page.getByRole("listitem").filter({ hasText: "Website" })).toBeVisible();

await page.getByRole("link", { name: "Time" }).click();
const months = [["2026-11-03", "Nov"], ["2026-10-05", "Oct"], ["2026-09-07", "Sep"], ["2026-08-04", "Aug"]];
for (const [d, n] of months) {
  const f = page.getByRole("form", { name: "Add a time entry" });
  await f.getByLabel("Project").selectOption({ label: "Website · Acme" });
  await f.getByLabel("Date").fill(d);
  await f.getByLabel("Duration").fill("1:00");
  await f.getByLabel("Note").fill(`Work ${n}`);
  await f.getByRole("button", { name: "Add entry" }).click();
  await expect(page.getByRole("listitem").filter({ hasText: `Work ${n}` })).toBeVisible();
}

async function draft(from, to) {
  await page.goto("/invoices");
  await page.getByLabel("Client").selectOption({ label: "Acme" });
  await page.getByLabel("From").fill(from);
  await page.getByLabel("To").fill(to);
  await page.getByRole("button", { name: "Create draft" }).click();
  await expect(page.getByRole("button", { name: "Finalise", exact: true })).toBeVisible();
  return new URL(page.url()).pathname.split("/").at(-1);
}
async function finalise() {
  await page.getByRole("button", { name: "Finalise", exact: true }).click();
  await page.getByRole("button", { name: "Yes, finalise" }).click();
  await expect(page.getByRole("button", { name: "Mark as sent" })).toBeVisible();
}
const api = (m, path, data) => page.request.fetch(path, { method: m, data });
const body = async (r) => ({ status: r.status(), body: await r.text().then((t) => { try { return JSON.parse(t); } catch { return t; } }) });

// invoices: INV1 Nov (paid flow), INV2 Oct (stays draft), INV3 Sep (credited), INV4 Aug (finalised only)
const inv1 = await draft("2026-11-01", "2026-11-30"); await finalise();
const inv1Detail = await (await api("GET", `/v1/invoices/${inv1}`)).json();
results.inv1 = { invoiceDate: inv1Detail.invoiceDate, dueDate: inv1Detail.dueDate };
const due = inv1Detail.dueDate;
const dayAfter = (d, n) => { const x = new Date(d + "T00:00:00Z"); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };

// C1: not shown / refused for draft
const inv2 = await draft("2026-10-01", "2026-10-31");
await expect(page.getByRole("heading", { name: "Payment" })).toHaveCount(0);
await shot("c1-draft-has-no-payment");
results.c1_draft = { put: await body(await api("PUT", `/v1/invoices/${inv2}/payment`, { paidOn: "2026-12-14" })), del: await body(await api("DELETE", `/v1/invoices/${inv2}/payment`)) };

// INV1 not yet sent: never overdue
const inv1Unsent = await (await api("GET", `/v1/invoices/${inv1}?today=${dayAfter(due, 10)}`)).json();
results.c2_unsent_far_after_due = inv1Unsent.progress;

await page.goto(`/invoices/${inv1}`);
await page.getByRole("button", { name: "Mark as sent" }).click();
await expect(page.getByRole("list", { name: "Send history" }).getByRole("listitem")).toHaveCount(1);

// C2 around due date, via UI detail page and API
results.c2_around_due = {};
for (const [k, n] of [["day_before", -1], ["on_due_date", 0], ["day_after", 1]]) {
  const day = dayAfter(due, n);
  const r = await (await api("GET", `/v1/invoices/${inv1}?today=${day}`)).json();
  results.c2_around_due[k] = { day, progress: r.progress };
  await page.goto(`/invoices/${inv1}?today=${day}`);
  await expect(page.getByText(new RegExp(`${r.progress === "overdue" ? "Overdue" : "Sent"}\\. Invoice date`))).toBeVisible();
  if (n === 0) await shot("c2-sent-on-due-date");
  if (n === 1) await shot("c2-overdue-day-after-due");
}

// C3 list: filters
const li = page.getByRole("list", { name: "Invoices" }).getByRole("listitem");
await page.goto(`/invoices?today=${dayAfter(due, 1)}`);
await shot("c3-list-all-status");
await page.getByRole("link", { name: "Open", exact: true }).click();
await expect(li.filter({ hasText: "-0001" })).toBeVisible();
await expect(li.filter({ hasText: "Draft" })).toHaveCount(0);
await shot("c3-list-open");
await page.getByRole("link", { name: "Overdue", exact: true }).click();
await expect(li.filter({ hasText: "-0001" })).toContainText("Overdue");
await shot("c3-list-overdue-day-after");
await page.goto(`/invoices?progress=overdue&today=${due}`);
await expect(page.getByText("No overdue invoices.")).toBeVisible();
await shot("c3-list-overdue-on-due-date");
const apiList = async (q) => (await (await api("GET", `/v1/invoices?${q}`)).json());
const rows = (l) => l.invoices.map((i) => `${i.number ?? "draft"}:${i.progress}`);
results.c3_api = {
  open_on_due: rows(await apiList(`progress=open&today=${due}`)),
  overdue_on_due: rows(await apiList(`progress=overdue&today=${due}`)),
  overdue_day_after: rows(await apiList(`progress=overdue&today=${dayAfter(due, 1)}`)),
  invalid_filter: (await api("GET", `/v1/invoices?progress=bogus`)).status(),
};

// C1 UI: pay day after due, then it wins over overdue, undo
await page.goto(`/invoices/${inv1}?today=${dayAfter(due, 1)}`);
await shot("c1-finalised-payment-section");
await page.getByLabel("Payment date").fill(dayAfter(due, 5));
await shot("c1-payment-date-filled");
await page.getByRole("button", { name: "Mark as paid" }).click();
await expect(page.getByText("Paid in full on")).toBeVisible();
await expect(page.getByText(/Paid\. Invoice date/)).toBeVisible();
await shot("c1-marked-paid-ui");
results.c2_paid_wins = (await (await api("GET", `/v1/invoices/${inv1}?today=${dayAfter(due, 30)}`)).json()).progress;
await page.goto(`/invoices?progress=overdue&today=${dayAfter(due, 30)}`);
await expect(page.getByText("No overdue invoices.")).toBeVisible();
await page.getByRole("link", { name: "All", exact: true }).click();
await expect(li.filter({ hasText: "-0001" })).toContainText("Paid");
await shot("c3-list-all-paid");
await page.goto(`/invoices/${inv1}?today=${dayAfter(due, 30)}`);
await page.getByRole("button", { name: "Undo payment" }).click();
await expect(page.getByRole("button", { name: "Mark as paid" })).toBeVisible();
await expect(page.getByText(/Overdue\. Invoice date/)).toBeVisible();
await shot("c1-payment-cleared-ui");
// API set/clear + idempotence (for audit counts)
results.c1_api = {
  put: await body(await api("PUT", `/v1/invoices/${inv1}/payment`, { paidOn: dayAfter(due, 2) })),
  put_again: await body(await api("PUT", `/v1/invoices/${inv1}/payment`, { paidOn: dayAfter(due, 2) })),
  del: await body(await api("DELETE", `/v1/invoices/${inv1}/payment`)),
  del_again: await body(await api("DELETE", `/v1/invoices/${inv1}/payment`)),
};
results.c1_api_bad_date = (await api("PUT", `/v1/invoices/${inv1}/payment`, { paidOn: "nonsense" })).status();

// INV3: finalise, send, credit
const inv3 = await draft("2026-09-01", "2026-09-30"); await finalise();
await page.getByRole("button", { name: "Mark as sent" }).click();
await expect(page.getByRole("list", { name: "Send history" }).getByRole("listitem")).toHaveCount(1);
await page.getByRole("button", { name: "Credit invoice" }).click();
await page.getByRole("button", { name: "Yes, credit" }).click();
await expect(page.getByRole("heading", { name: /Credit note/ })).toBeVisible();
const cnId = new URL(page.url()).pathname.split("/").at(-1);
await shot("c1-credit-note-no-payment");
await expect(page.getByRole("heading", { name: "Payment" })).toHaveCount(0);
results.c1_credit_note = { put: await body(await api("PUT", `/v1/invoices/${cnId}/payment`, { paidOn: "2026-12-14" })), del: await body(await api("DELETE", `/v1/invoices/${cnId}/payment`)) };
const far = "2030-01-01";
results.c2_credited_and_note_never_overdue = {
  credited: (await (await api("GET", `/v1/invoices/${inv3}?today=${far}`)).json()).progress,
  credit_note: (await (await api("GET", `/v1/invoices/${cnId}?today=${far}`)).json()).progress,
};
await page.goto(`/invoices?today=${far}`);
await shot("c2-credited-and-note-list-2030");
results.c2_overdue_list_2030 = rows(await apiList(`progress=overdue&today=${far}`));
// credited invoice can be paid (PR decision 4)
results.credited_pay = (await api("PUT", `/v1/invoices/${inv3}/payment`, { paidOn: "2026-12-20" })).status();
results.credited_progress_paid = (await (await api("GET", `/v1/invoices/${inv3}?today=${far}`)).json()).progress;
await api("DELETE", `/v1/invoices/${inv3}/payment`);

// INV4 finalised, not sent
const inv4 = await draft("2026-08-01", "2026-08-31"); await finalise();
results.c2_finalised_unsent_2030 = (await (await api("GET", `/v1/invoices/${inv4}?today=${far}`)).json()).progress;

// Other-workspace isolation: second user cannot pay inv1
results.ids = { inv1, inv2, inv3, cnId, inv4 };
await context.close();
const ctx2 = await browser.newContext({ baseURL: BASE });
const p2 = await ctx2.newPage();
await p2.goto("/sign-up");
await p2.getByLabel("Email address").fill(`other-${Date.now()}@example.com`);
await p2.getByLabel("Password").fill(password);
await p2.getByRole("button", { name: "Sign up" }).click();
await expect(p2).toHaveURL("/time");
const r = await p2.request.fetch(`/v1/invoices/${inv1}/payment`, { method: "PUT", data: { paidOn: "2026-12-14" } });
results.other_workspace_put = r.status();
await browser.close();
writeFileSync(`${OUT}/results.json`, JSON.stringify(results, null, 2));
console.log(JSON.stringify(results, null, 2));
