/* Type into the Site Users search and count server-action POSTs. */
const fs = require('node:fs'); const path = require('node:path');
const repo = 'd:/Projects/Website_Project/UoG-Website';
const { chromium } = require(path.join(repo, 'scripts/perf/node_modules/playwright-core'));
const env = Object.fromEntries(fs.readFileSync(path.join(repo, '.env'), 'utf8').split(/\r?\n/).filter(l => /^[A-Z_]+=/.test(l)).map(l => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1)]));
(async () => {
  const browser = await chromium.launch({ executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', headless: true, args: ['--no-proxy-server'] });
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } }); page.setDefaultTimeout(120000);
    await page.goto('http://localhost/admin', { waitUntil: 'domcontentloaded' });
    await page.getByRole('button', { name: /sign in/i }).first().click();
    await page.locator('#username').fill(env.KEYCLOAK_DEV_USERNAME || 'devuser'); await page.locator('#password').fill(env.KEYCLOAK_DEV_PASSWORD || '');
    await page.locator('#kc-login').click();
    await page.waitForURL(u => u.origin === 'http://localhost' && u.pathname.startsWith('/admin'));
    await page.waitForSelector('[data-perf-navigation-ready="true"]');
    const r = await page.evaluate(async () => (await fetch('/admin/api/workspace/sites/?page=1&page_size=5')).json());
    await page.goto(`http://localhost/admin/sites/${r.results[0].id}/admin/users`, { waitUntil: 'domcontentloaded' });
    const field = page.getByRole('textbox', { name: 'Search name, email or username' });
    await field.waitFor(); await page.waitForLoadState('networkidle').catch(() => {}); await page.waitForTimeout(4000);
    const posts = []; page.on('request', q => { if (q.method() === 'POST' && q.headers()['next-action']) posts.push({ t: Date.now(), a: q.headers()['next-action'].slice(0, 8) }); });
    const t0 = Date.now();
    await field.click(); await field.pressSequentially('abebe', { delay: 80 });
    await page.waitForTimeout(6000);
    const value = await field.inputValue();
    const rows = await page.locator('table[aria-label="Site users"] tbody tr').count();
    console.log(JSON.stringify({ label: process.argv[2], typed: value, key_delay_ms: 80, posts: posts.length, byAction: posts.reduce((m, p) => (m[p.a] = (m[p.a] || 0) + 1, m), {}), last_post_after_ms: posts.length ? posts.at(-1).t - t0 : null, rows }));
  } finally { await browser.close(); }
})().catch(e => { console.error('probe failed:', e.message.split('\n')[0]); process.exitCode = 1; });
