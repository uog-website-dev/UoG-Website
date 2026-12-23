const { chromium } = require("playwright-core");
const assert = require("node:assert/strict");

async function check(browser, host, width) {
  const page = await browser.newPage({viewport: {width, height: 920}, reducedMotion: "reduce"});
  try {
    await page.goto("http://" + host + "/builder-showcase", {waitUntil: "domcontentloaded", timeout: 120000});
    await page.waitForFunction(() => {
      const root = document.querySelector("[data-layout-version]");
      return root && Number(root.dataset.viewportWidth) <= innerWidth && root.querySelector("[data-features-showcase][data-features-design=strip]");
    });
    await page.evaluate(() => document.fonts.ready);
    await page.waitForTimeout(1000);
    const result = await page.evaluate(() => {
      const strip = document.querySelector("[data-features-showcase][data-features-design=strip]");
      const hero = document.querySelector("[data-widget-type=hero_image]");
      const rect = strip.getBoundingClientRect();
      return {
        overlap: Math.round(hero.getBoundingClientRect().bottom - rect.top),
        percent: Math.round(100 * rect.width / strip.parentElement.parentElement.getBoundingClientRect().width),
        covered: [...hero.querySelectorAll("a,button")].filter(e => e.offsetWidth && e.getBoundingClientRect().bottom > rect.top).length,
        overflow: document.documentElement.scrollWidth - innerWidth
      };
    });
    console.log(host, width, result);
    assert.equal(result.covered, 0);
    assert.equal(result.overflow, 0);
    assert.equal(result.percent, width < 768 ? 100 : 94);
    assert.ok(width < 768 ? result.overlap <= 0 : result.overlap === 60);
  } finally {
    await page.close();
  }
}

(async () => {
  const browser = await chromium.launch({channel: process.env.BROWSER_CHANNEL || "msedge"});
  try {
    for (const host of ["localhost", "aau-review.localhost"]) {
      for (const width of [1440, 390]) await check(browser, host, width);
    }
  } finally {
    await browser.close();
  }
})();
