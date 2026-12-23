/* Sit on a Site dashboard and record server-action POSTs by Next-Action id. */
const fs = require('node:fs');
const path = require('node:path');
const repo = 'd:/Projects/Website_Project/UoG-Website';
const { chromium } = require(path.join(repo, 'scripts/perf/node_modules/playwright-core'));
const env = Object.fromEntries(fs.readFileSync(path.join(repo, '.env'), 'utf8').split(/\r?\n/)
  .filter(l => /^[A-Z_]+=/.test(l)).map(l => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1)]));
const route = process.argv[2] || 'dashboard';
const seconds = Number(process.argv[3] || 45);
(async () => {
  const browser = await chromium.launch({ executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', headless: true, args: ['--no-proxy-server'] });
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
    page.setDefaultTimeout(120000);
    await page.goto('http://localhost/admin', { waitUntil: 'domcontentloaded' });
    await page.getByRole('button', { name: /sign in/i }).first().click();
    await page.locator('#username').fill(env.KEYCLOAK_DEV_USERNAME || 'devuser');
    await page.locator('#password').fill(env.KEYCLOAK_DEV_PASSWORD || '');
    await page.locator('#kc-login').click();
    await page.waitForURL(u => u.origin === 'http://localhost' && u.pathname.startsWith('/admin'));
    await page.waitForSelector('[data-perf-navigation-ready="true"]');
    const r = await page.evaluate(async () => (await fetch('/admin/api/workspace/sites/?page=1&page_size=5')).json());
    const site = `/admin/sites/${r.results[0].id}/admin`;
    const posts = [];
    const t0 = Date.now();
    page.on('request', q => { if (q.method() === 'POST' && q.headers()['next-action']) posts.push({ t: Date.now() - t0, url: q.url().replace('http://localhost', ''), action: q.headers()['next-action'] }); });
    await page.goto(`http://localhost${site}${route === 'dashboard' ? '' : '/' + route}`, { waitUntil: 'domcontentloaded' });
    await page.waitForLoadState('networkidle').catch(() => {});
    await page.waitForTimeout(3000);
    const before = posts.length;
    if (process.argv[4]) {
      await page.getByRole('navigation', { name: 'Site sections' }).getByRole('link').filter({ hasText: process.argv[4] }).first().click();
      posts.push({ t: Date.now() - t0, url: 'CLICK ' + process.argv[4], action: 'click' });
    }
    await page.waitForTimeout(seconds * 1000);
    console.log('posts on start route before click:', before);
    const counts = {};
    for (const p of posts) counts[p.action] = (counts[p.action] || 0) + 1;
    console.log(JSON.stringify({ route, seconds, total: posts.length, byAction: counts, first: posts.slice(0, 5) }, null, 1));
  } finally { await browser.close(); }
})().catch(e => { console.error('probe failed:', e.message.split('\n')[0]); process.exitCode = 1; });
