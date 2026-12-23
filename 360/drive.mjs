import { createRequire } from "node:module";
import { writeFileSync, readFileSync, readdirSync, renameSync } from "node:fs";
const require = createRequire("/home/worker/work/huygen/360/apps/web/package.json");
const { chromium } = require("@playwright/test");
const out = process.argv[2];
const titles = ["webcal:// is read as https://, other schemes refused", "Every resolved address public, connection to the checked one", "At most 3 redirects, each checked", "No credentials and no cookies", "At most 10 s and 5 MB after decompression", "Not iCalendar is refused, text/plain accepted", "401/403/404/410 stopped working, other failures unreachable", "Address in no log or error"];
const browser = await chromium.launch();
const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, recordVideo: { dir: `${out}/v`, size: { width: 1280, height: 800 } } });
const page = await context.newPage();
const t0 = Date.now();
for (let n = 1; n <= 8; n++) {
  const from = (Date.now() - t0) / 1000;
  await page.goto(`http://127.0.0.1:4555/c${n}?t=${encodeURIComponent(`Criterion ${n}: ${titles[n - 1]}`)}`);
  await page.click("#b");
  await page.locator("#done").waitFor({ timeout: 90000 });
  await page.waitForTimeout(1200);
  await page.screenshot({ path: `${out}/criterion-${n}.png`, fullPage: true });
  console.log(n, await page.locator("#done").textContent());
  for (const row of await page.locator("tr:has(.no)").allTextContents()) console.log("  FAIL", row);
  writeFileSync(`${out}/../c${n}.time`, `${from} ${(Date.now() - t0) / 1000}`);
  if (n === 2) { await page.mouse.wheel(0, 2000); await page.waitForTimeout(800); }
}
const esc = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;");
await page.setContent(`<body style="font:13px system-ui;margin:20px"><h2>Criterion 9: tests against a local listener, and checks</h2><pre style="font-size:11px">${esc(readFileSync(`${out}/test-output.txt`, "utf8"))}</pre>`);
await page.waitForTimeout(1500);
await page.screenshot({ path: `${out}/criterion-9.png`, fullPage: true });
for (let i = 0; i < 6; i++) { await page.mouse.wheel(0, 700); await page.waitForTimeout(500); }
await context.close();
await browser.close();
renameSync(`${out}/v/${readdirSync(`${out}/v`)[0]}`, `${out}/session.webm`);
