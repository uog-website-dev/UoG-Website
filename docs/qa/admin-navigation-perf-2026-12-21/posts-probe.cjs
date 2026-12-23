/* Warm-dev navigation measurement for the admin console.
 * Reads devuser credentials from the repo .env (never printed).
 * Usage: node nav-measure.cjs <label> <outDir> [passes]
 * Pass 0 warms dev compilation and is reported separately.
 */
const fs = require('node:fs');
const path = require('node:path');
const repo = 'd:/Projects/Website_Project/UoG-Website';
const { chromium } = require(path.join(repo, 'scripts/perf/node_modules/playwright-core'));
const env = Object.fromEntries(fs.readFileSync(path.join(repo, '.env'), 'utf8').split(/\r?\n/)
  .filter(l => /^[A-Z_]+=/.test(l)).map(l => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1)]));
const ORIGIN = process.env.ORIGIN || 'http://localhost';
const label = process.argv[2] || 'run';
const outDir = process.argv[3] || __dirname;
const passes = Number(process.argv[4] || 3);
const out = null;

(async () => {
  const browser = await chromium.launch({ executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', headless: true, args: ['--no-proxy-server'] });
  const result = { label, samples: [], breadcrumb: [], usersSearch: null, console: [], failures: [] };
  const save = () => fs.writeFileSync(out, JSON.stringify(result, null, 2));
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
    page.setDefaultTimeout(120000);
    page.on('console', m => { if (m.type() === 'error') result.console.push(m.text().slice(0, 200)); });
    page.on('pageerror', e => result.console.push('pageerror: ' + String(e.message).slice(0, 200)));
    await page.goto(`${ORIGIN}/admin`, { waitUntil: 'domcontentloaded' });
    await page.getByRole('button', { name: /sign in/i }).first().click();
    await page.locator('#username').fill(env.KEYCLOAK_DEV_USERNAME || 'devuser');
    await page.locator('#password').fill(env.KEYCLOAK_DEV_PASSWORD || '');
    await page.locator('#kc-login').click();
    await page.waitForURL(u => u.origin === ORIGIN && u.pathname.startsWith('/admin'));
    await page.waitForSelector('[data-perf-navigation-ready="true"]');

    const r = await page.evaluate(async () => (await fetch('/admin/api/workspace/sites/?page=1&page_size=5')).json());
    const siteHref = process.env.SITE_PATH || `/admin/sites/${r.results[0].id}/admin`;
    await page.goto(`${ORIGIN}${siteHref}`, { waitUntil: 'domcontentloaded' });
    const siteNav = page.getByRole('navigation', { name: 'Site sections' });
    const t = () => Date.now();
    let T0 = 0; const log = [];
    page.on('request', q => { if (T0) { const u=q.url().replace(ORIGIN,''); if (/_next\/static|\.(woff2|png|webp|svg)/.test(u)) return; q.__s=t()-T0; } });
    page.on('requestfinished', q => { if (T0 && q.__s!=null) log.push(`${q.method()} ${q.headers()['rsc']?'RSC ':''}${q.url().replace(ORIGIN,'').slice(0,110)} start=${q.__s} end=${t()-T0}`); });
    for (let pass=0; pass<4; pass++) {
      await siteNav.getByRole('link').filter({hasText:'Footer'}).first().click();
      await page.waitForFunction(() => document.querySelector('nav[aria-label="Breadcrumb"] [aria-current="page"]')?.textContent.trim()==='Footer');
      await page.waitForLoadState('networkidle').catch(()=>{});
      await page.waitForTimeout(500);
      log.length=0; T0=t();
      await siteNav.getByRole('link').filter({hasText:'Posts'}).first().click();
      const marks = await page.evaluate(() => new Promise(res => { const t0=performance.now(); const m={}; const tick=()=>{const bc=document.querySelector('nav[aria-label="Breadcrumb"] [aria-current="page"]')?.textContent.trim(); if(bc==='Posts'&&m.bc==null) m.bc=Math.round(performance.now()-t0); const busy=document.querySelector('main [role="status"][aria-busy="true"]'); if(busy&&m.busy==null) m.busy=Math.round(performance.now()-t0), m.busyText=busy.textContent.slice(0,40); if(m.bc!=null&&!busy){m.done=Math.round(performance.now()-t0);return res(m);} if(performance.now()-t0<20000) requestAnimationFrame(tick); else res(m);}; tick(); }));
      const total=t()-T0;
      await page.waitForLoadState('networkidle').catch(()=>{});
      console.log(`pass ${pass} total=${total}`, JSON.stringify(marks)); log.forEach(l=>console.log('   ',l));
    }
  } catch (e) { console.error(e.message); } finally { await browser.close(); }
})();
