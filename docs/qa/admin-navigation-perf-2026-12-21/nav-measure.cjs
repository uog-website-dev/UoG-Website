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
const out = path.join(outDir, `nav-${label}.json`);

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
    await siteNav.getByRole('link').first().waitFor();
    const only = process.env.SECTIONS ? process.env.SECTIONS.split(',') : null;
    const labels = (await siteNav.getByRole('link').allInnerTexts()).map(t => t.split('\n')[0].trim()).filter(n => !only || only.includes(n));
    result.site = siteHref; result.sections = labels;

    let reqs = [];
    page.on('request', q => {
      const u = q.url();
      if (/webpack-hmr|\/_next\/static|__nextjs|favicon|\.(woff2|png|webp|svg|jpe?g)(\?|$)|:9000\//.test(u)) return;
      reqs.push({ m: q.method(), u: u.replace(ORIGIN, '').replace(/\?.*/, ''), rsc: !!q.headers()['rsc'] });
    });
    await page.evaluate(() => { window.__marker = 'alive'; });

    for (let pass = 0; pass < passes; pass++) {
      for (const name of labels) {
        const link = siteNav.getByRole('link').filter({ hasText: name }).first();
        const href = await link.getAttribute('href');
        if (new URL(page.url()).pathname.replace(/\/$/, '') === href.replace(/\/$/, '')) continue;
        reqs = [];
        // Poll in-page for the moment the rail highlight moves (aria-current on the clicked link).
        await page.evaluate(n => {
          window.__hl = null; window.__pend = null; const t0 = performance.now();
          const tick = () => {
            // Pending feedback: the clicked link renders [data-nav-pending] while its navigation is in flight.
            if (window.__pend == null) {
              const pend = [...document.querySelectorAll('nav[aria-label="Site sections"] a')].find(a => a.textContent.startsWith(n) && a.querySelector('[data-nav-pending]'));
              if (pend) window.__pend = performance.now() - t0;
            }
            const cur = [...document.querySelectorAll('nav[aria-label="Site sections"] a[aria-current="page"]')].map(a => a.textContent);
            if (cur.some(t => t.startsWith(n))) { window.__hl = performance.now() - t0; return; }
            if (performance.now() - t0 < 120000) requestAnimationFrame(tick);
          };
          requestAnimationFrame(tick); window.__t0 = t0;
        }, name);
        const t0 = Date.now();
        await link.click();
        const ok = await page.waitForFunction(n => {
          const cur = document.querySelector('nav[aria-label="Breadcrumb"] [aria-current="page"]');
          return cur && cur.textContent.trim() === n && !document.querySelector('main [role="status"][aria-busy="true"]');
        }, name, { timeout: 90000 }).then(() => true, () => false);
        const contentMs = Date.now() - t0;
        if (!ok) result.failures.push(`content-timeout:${pass}:${name}`);
        await page.waitForLoadState('networkidle', { timeout: 30000 }).catch(() => {});
        const settleMs = Date.now() - t0;
        const highlightMs = await page.evaluate(() => window.__hl == null ? null : Math.round(window.__hl));
        const pendingMs = await page.evaluate(() => window.__pend == null ? null : Math.round(window.__pend));
        const kept = await page.evaluate(() => window.__marker === 'alive');
        result.samples.push({ pass, section: name, highlight_ms: highlightMs, pending_ms: pendingMs, content_ms: contentMs, settle_ms: settleMs, softNav: kept,
          requests: reqs.length, rsc: reqs.filter(x => x.rsc).length, posts: reqs.filter(x => x.m === 'POST').length,
          workspace: reqs.filter(x => x.u.includes('/api/workspace')).length, reads: reqs.filter(x => x.u.includes('/api/reads')).length,
          detail: reqs.map(x => `${x.m}${x.rsc ? '(rsc)' : ''} ${x.u}`) });
        console.log(JSON.stringify(result.samples.at(-1), (k, v) => k === 'detail' ? undefined : v));
        save();
      }
    }

    // Users search: type a five-letter query at human speed and count reads.
    if (labels.includes('Users')) {
      await siteNav.getByRole('link').filter({ hasText: 'Users' }).first().click();
      const field = page.getByRole('textbox', { name: 'Search name, email or username' });
      await field.waitFor();
      await page.waitForLoadState('networkidle').catch(() => {});
      reqs = [];
      const t0 = Date.now();
      await field.pressSequentially('abebe', { delay: 80 });
      await page.waitForLoadState('networkidle').catch(() => {});
      await page.waitForTimeout(800);
      result.usersSearch = { typed: 'abebe', key_delay_ms: 80, posts: reqs.filter(x => x.m === 'POST').length, requests: reqs.length, ms_to_idle: Date.now() - t0 };
      console.log('usersSearch', JSON.stringify(result.usersSearch));
      await field.fill('');
    }

    // Breadcrumb: click the Site-name crumb from a section.
    for (const name of labels.filter(n => n !== 'Dashboard' && n !== 'Visual Builder').slice(0, 3)) {
      await siteNav.getByRole('link').filter({ hasText: name }).first().click();
      await page.waitForFunction(n => document.querySelector('nav[aria-label="Breadcrumb"] [aria-current="page"]')?.textContent.trim() === n, name);
      await page.evaluate(() => { window.__marker = 'alive'; });
      const crumb = page.locator('nav[aria-label="Breadcrumb"] a').nth(1);
      const href = await crumb.getAttribute('href');
      const t0 = Date.now();
      await crumb.click();
      await page.waitForLoadState('domcontentloaded');
      await page.waitForTimeout(1500);
      const landed = new URL(page.url()).pathname;
      const kept = await page.evaluate(() => window.__marker === 'alive').catch(() => false);
      const status = await page.evaluate(() => document.title).catch(() => '');
      result.breadcrumb.push({ from: name, href, landed, softNav: kept, title: status, ms: Date.now() - t0 });
      console.log('breadcrumb', JSON.stringify(result.breadcrumb.at(-1)));
      save();
      if (!landed.startsWith('/admin')) await page.goto(`${ORIGIN}${siteHref}`, { waitUntil: 'domcontentloaded' });
      await siteNav.getByRole('link').first().waitFor();
    }
  } finally {
    save();
    await browser.close();
  }
})().catch(e => { console.error('measure failed:', e.message.split('\n')[0]); process.exitCode = 1; });
