/* Verify breadcrumb lands on the Site dashboard and Users search result settles. */
const fs = require('node:fs'); const path = require('node:path');
const repo = 'd:/Projects/Website_Project/UoG-Website';
const { chromium } = require(path.join(repo, 'scripts/perf/node_modules/playwright-core'));
const env = Object.fromEntries(fs.readFileSync(path.join(repo, '.env'), 'utf8').split(/\r?\n/).filter(l => /^[A-Z_]+=/.test(l)).map(l => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1)]));
(async () => {
  const browser = await chromium.launch({ executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', headless: true, args: ['--no-proxy-server'] });
  const out = {};
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } }); page.setDefaultTimeout(120000);
    await page.goto('http://localhost/admin', { waitUntil: 'domcontentloaded' });
    await page.getByRole('button', { name: /sign in/i }).first().click();
    await page.locator('#username').fill(env.KEYCLOAK_DEV_USERNAME || 'devuser'); await page.locator('#password').fill(env.KEYCLOAK_DEV_PASSWORD || '');
    await page.locator('#kc-login').click();
    await page.waitForURL(u => u.origin === 'http://localhost' && u.pathname.startsWith('/admin'));
    await page.waitForSelector('[data-perf-navigation-ready="true"]');
    const r = await page.evaluate(async () => (await fetch('/admin/api/workspace/sites/?page=1&page_size=5')).json());
    const site = `/admin/sites/${r.results[0].id}/admin`;
    // Breadcrumb from Pages to the Site dashboard.
    await page.goto(`http://localhost${site}/pages`, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => document.querySelector('nav[aria-label="Breadcrumb"] [aria-current="page"]')?.textContent.trim() === 'Pages');
    await page.evaluate(() => { window.__marker = 1; });
    const t0 = Date.now();
    await page.locator('nav[aria-label="Breadcrumb"] a').nth(1).click();
    await page.waitForFunction(s => location.pathname.replace(/\/$/, '') === s && document.querySelector('[data-perf-section="dashboard"]'), site, { timeout: 60000 });
    out.breadcrumb = { landed: new URL(page.url()).pathname, ms: Date.now() - t0, softNav: await page.evaluate(() => window.__marker === 1), dashboardRendered: true };
    // Home crumb goes to the console home, not the public site.
    out.homeCrumbHref = await page.locator('nav[aria-label="Breadcrumb"] a').first().getAttribute('href');
    // Users search: wait until not busy, then record rows.
    await page.goto(`http://localhost${site}/users`, { waitUntil: 'domcontentloaded' });
    const field = page.getByRole('textbox', { name: 'Search name, email or username' });
    await field.waitFor();
    const table = page.locator('table[aria-label="Site users"]');
    await page.waitForFunction(() => document.querySelector('table[aria-label="Site users"]')?.getAttribute('aria-busy') === 'false');
    out.usersInitialRows = await table.locator('tbody tr').count();
    const posts = []; page.on('request', q => { if (q.method() === 'POST' && q.headers()['next-action']) posts.push(Date.now()); if (q.method() === 'POST' && q.headers()['next-action']) console.error('POST body:', (q.postData()||'').slice(0,200)); }); page.on('response', async s => { if (s.request().method()==='POST' && s.request().headers()['next-action']) { const t = await s.text().catch(()=>'' ); console.error('RESP', s.status(), t.replace(/\S+@\S+/g,'<email>').slice(0,300)); } });
    const t1 = Date.now();
    await field.click(); await field.pressSequentially(process.env.Q || 'abebe', { delay: 80 });
    await page.waitForTimeout(400);
    await page.waitForFunction(() => document.querySelector('table[aria-label="Site users"]')?.getAttribute('aria-busy') === 'false', null, { timeout: 60000 });
    out.usersSearch = { posts: posts.length, settled_ms: Date.now() - t1, rows: await table.locator('tbody tr').count(), firstRow: (await table.locator('tbody tr').first().innerText()).split('\n')[0].slice(0, 40).replace(/\S+@\S+/g, '<email>') };
  } finally { console.log(JSON.stringify(out)); await browser.close(); }
})().catch(e => { console.error('verify failed:', e.message.split('\n')[0]); process.exitCode = 1; });
