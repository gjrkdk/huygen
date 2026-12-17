const { chromium } = require('/home/worker/work/huygen/242/apps/web/node_modules/@playwright/test');
const S = '/home/worker/tmp/claude-1001/s/819841561018/scratchpad';
(async () => {
  const b = await chromium.launch({ headless: true });
  const ctx = await b.newContext({ viewport: { width: 1100, height: 800 }, recordVideo: { dir: S + '/video', size: { width: 1100, height: 800 } } });
  const p = await ctx.newPage();
  await p.goto('file://' + S + '/site/README.html');
  const link = p.getByRole('link', { name: 'Self hosting' });
  const linkCount = await link.count();
  console.log('README link "Self hosting" count:', linkCount, 'href:', await link.first().getAttribute('href'));
  await link.first().scrollIntoViewIfNeeded();
  await p.waitForTimeout(600);
  await p.screenshot({ path: S + '/ev/c1-1-readme-link.png' });
  await link.first().click();
  await p.waitForURL(/self-hosting\.html$/);
  console.log('navigated to:', p.url().split('/site/')[1]);
  const h1 = await p.locator('h1').first().textContent();
  console.log('guide h1:', h1);
  await p.waitForTimeout(500);
  await p.screenshot({ path: S + '/ev/c1-2-guide-top.png' });
  // every point of the issue must have a section
  const sections = ['Requirements','Install','Make a secret','Behind a proxy and https','Email for invoices','Peppol','Who can sign up','Back up and restore','Update','Versions'];
  for (const s of sections) {
    const h = p.locator('h2', { hasText: s });
    const n = await h.count();
    console.log(`section "${s}": ${n ? 'present' : 'MISSING'}`);
  }
  const checks = {
    'openssl rand -base64 32': 'openssl rand -base64 32',
    'Caddyfile reverse_proxy': 'reverse_proxy localhost:3000',
    'SMTP settings': 'EMAIL_TRANSPORT=smtp',
    'Recommand account': 'recommand.eu',
    'SIGN_UP first/open': 'open',
    'pg_dump': 'pg_dump',
    'pg_restore': 'pg_restore',
    'pull and up': 'docker compose pull && docker compose up -d',
    'tags 0.1.0 / 0.1 / latest / edge': 'edge',
  };
  const body = await p.locator('body').innerText();
  for (const [k, v] of Object.entries(checks)) console.log(`point "${k}": ${body.includes(v) ? 'present' : 'MISSING'}`);
  for (const t of ['0.1.0','0.1 ','latest','edge']) console.log(`tag ${t.trim()} in table:`, (await p.locator('td', { hasText: new RegExp('^`?' + t.trim() + '`?$') }).count()) > 0);
  await p.locator('h2', { hasText: 'Who can sign up' }).scrollIntoViewIfNeeded();
  await p.waitForTimeout(400);
  await p.screenshot({ path: S + '/ev/c1-3-sign-up-section.png' });
  await p.locator('h2', { hasText: 'Versions' }).scrollIntoViewIfNeeded();
  await p.waitForTimeout(400);
  await p.screenshot({ path: S + '/ev/c1-4-versions-section.png' });
  await p.locator('h2', { hasText: 'Back up and restore' }).scrollIntoViewIfNeeded();
  await p.waitForTimeout(400);
  await p.screenshot({ path: S + '/ev/c3-1-backup-section.png' });
  await ctx.close();
  await b.close();
  console.log('video:', await p.video().path());
})().catch(e => { console.error('ERR', e.message); process.exit(1); });
