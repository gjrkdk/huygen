const { chromium } = require('/home/worker/work/huygen/242/apps/web/node_modules/@playwright/test');
const S = '/home/worker/tmp/claude-1001/s/724152892661/scratchpad';
const results = [];
const rec = (c, name, ok, detail = '') => { results.push({ c, name, ok }); console.log(`[${c}] ${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ' :: ' + detail : ''}`); };
(async () => {
  const b = await chromium.launch({ headless: true });
  const ctx = await b.newContext({ viewport: { width: 1100, height: 800 }, recordVideo: { dir: S + '/video', size: { width: 1100, height: 800 } } });
  const p = await ctx.newPage();
  await p.goto('file://' + S + '/site/README.html');
  console.log('--- criterion 1: README links to the guide, and the guide covers every point');
  const link = p.getByRole('link', { name: 'Self hosting' });
  rec(1, 'README has link "Self hosting"', (await link.count()) === 1, 'href=' + (await link.first().getAttribute('href')));
  await p.locator('h2', { hasText: 'Self hosting' }).scrollIntoViewIfNeeded();
  await p.waitForTimeout(500);
  await p.screenshot({ path: S + '/ev/c1-1-readme-link.png' });
  await link.first().click();
  await p.waitForURL(/self-hosting\.html$/);
  rec(1, 'clicking the link opens the guide', true, p.url().split('/site/')[1]);
  await p.waitForTimeout(500);
  await p.screenshot({ path: S + '/ev/c1-2-guide-top.png' });
  const sections = ['Requirements', 'Install', 'Make a secret', 'Behind a proxy and https', 'Email for invoices', 'Peppol', 'Who can sign up', 'Back up and restore', 'Update', 'Versions'];
  for (const s of sections) rec(1, `section "${s}"`, (await p.locator('h2', { hasText: s }).count()) === 1);
  const body = await p.locator('body').innerText();
  const points = {
    'openssl rand -base64 32 for the secret': 'openssl rand -base64 32',
    'install with compose.yaml and the example .env': 'compose.yaml',
    'example .env (.env.example from the repository)': '.env.example',
    'BETTER_AUTH_URL behind a proxy': 'BETTER_AUTH_URL',
    'example Caddyfile for https': 'reverse_proxy localhost:3000',
    'SMTP for invoice emails': 'EMAIL_TRANSPORT=smtp',
    'Peppol through a Recommand account of your own': 'with an account of your own',
    'SIGN_UP first and open': 'SIGN_UP',
    'backup with pg_dump': 'pg_dump',
    'restore with pg_restore': 'pg_restore',
    'update with docker compose pull && up -d, after a backup': 'docker compose pull && docker compose up -d',
    'version pin 0.1.0 / 0.1 / latest / edge': 'edge',
  };
  for (const [k, v] of Object.entries(points)) rec(1, `point: ${k}`, body.includes(v));
  const tagRows = ['0.1.0', '0.1', 'latest', 'edge'];
  for (const t of tagRows) rec(1, `tag row ${t}`, (await p.locator('td code', { hasText: new RegExp('^' + t.replace('.', '\\.') + '$') }).count()) === 1);
  for (const s of ['Who can sign up', 'Behind a proxy and https', 'Versions']) {
    await p.locator('h2', { hasText: s }).scrollIntoViewIfNeeded();
    await p.waitForTimeout(350);
    await p.screenshot({ path: S + '/ev/c1-' + s.toLowerCase().replace(/[^a-z]+/g, '-') + '.png' });
  }
  console.log('--- criterion 3, the page as a user reads it');
  await p.locator('h2', { hasText: 'Back up and restore' }).scrollIntoViewIfNeeded();
  await p.waitForTimeout(350);
  await p.screenshot({ path: S + '/ev/c3-1-backup-section.png' });
  rec(3, 'guide shows docker compose exec pg_dump and pg_restore commands', body.includes('docker compose exec -T postgres pg_dump') && body.includes('docker compose exec -T postgres pg_restore'));
  console.log('--- criterion 4: dashes in the rendered pages');
  const readmeText = await (async () => { const q = await ctx.newPage(); await q.goto('file://' + S + '/site/README.html'); const t = await q.locator('body').innerText(); await q.close(); return t; })();
  rec(4, 'no en dash or em dash in the rendered guide', !/[\u2013\u2014]/.test(body), `count=${(body.match(/[\u2013\u2014]/g) || []).length}`);
  rec(4, 'no en dash or em dash in the rendered README', !/[\u2013\u2014]/.test(readmeText), `count=${(readmeText.match(/[\u2013\u2014]/g) || []).length}`);
  await ctx.close();
  await b.close();
  const failed = results.filter(r => !r.ok).length;
  console.log(`TOTAL checks ${results.length}, failed ${failed}`);
})().catch(e => { console.error('ERR', e.message); process.exit(1); });
