// Read-only public regression. Uses the same local Edge/axe prerequisites as qa-uog-brand.cjs.
const fs = require('node:fs');
const assert = require('node:assert/strict');
const { chromium } = require('./perf/node_modules/playwright-core');

(async () => {
  const output = 'docs/qa/uog-brand-2026-12-17';
  fs.mkdirSync(output, { recursive: true });
  const browser = await chromium.launch({
    executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', headless: true,
    args: ['--no-proxy-server', '--host-resolver-rules=MAP *.uog.local 127.0.0.1'],
  });
  const results = [];
  try {
    for (const host of ['localhost', 'coi.uog.local']) {
      for (const width of [390, 1440]) {
        const page = await browser.newPage({ viewport: { width, height: 1000 } });
        await page.goto(`http://${host}/events?year=2026&month=12`, { waitUntil: 'networkidle', timeout: 60000 });
        const calendar = page.getByRole('group', { name: 'December 2026 event calendar' });
        const day = calendar.getByRole('button', { name: /^17 December 2026,/ });
        await day.focus();
        await page.keyboard.press('Enter');
        await page.waitForURL(/on_date=2026-12-17/);
        await page.waitForLoadState('networkidle');
        await page.getByRole('group', { name: 'December 2026 event calendar' })
          .getByRole('button', { name: /^17 December 2026,/, pressed: true }).waitFor();
        await page.addScriptTag({ path: '.git/task-data/release-tools/node_modules/axe-core/axe.min.js' });
        const scan = await page.evaluate(async () => {
          const result = await axe.run(document, { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21aa'] } });
          return {
            violations: result.violations.map(v => ({ id: v.id, impact: v.impact, targets: v.nodes.map(n => n.target) })),
            incomplete: result.incomplete.map(v => ({ id: v.id, targets: v.nodes.map(n => n.target) })),
            overflow: document.documentElement.scrollWidth > innerWidth + 1,
          };
        });
        await page.screenshot({ path: `${output}/${host.replaceAll('.', '-')}-events-${width}.png`, fullPage: true });
        results.push({ host, width, keyboardSelection: 'passed', ...scan });
        assert.equal(scan.overflow, false);
        assert.deepEqual(scan.violations, [], `${host} at ${width}px must have no automated WCAG violations`);
        await page.close();
      }
    }
  } finally {
    fs.writeFileSync(`${output}/events-accessibility.json`, JSON.stringify(results, null, 2));
    await browser.close();
  }
  console.log(`Passed ${results.length} Site/viewport calendar keyboard and axe checks.`);
})().catch(error => { console.error(error); process.exitCode = 1; });
