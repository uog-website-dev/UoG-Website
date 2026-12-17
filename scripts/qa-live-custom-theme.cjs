// Read-only check against a Site with a saved Custom palette. No response overrides.
const assert = require("node:assert/strict");
const { chromium } = require("./perf/node_modules/playwright-core");

async function check() {
  const browser = await chromium.launch({ channel: "msedge" });
  try {
    for (const width of [1440, 390]) {
      const page = await browser.newPage({ viewport: { width, height: 900 } });
      await page.goto(process.argv[2] || "http://aau-review.localhost/", {
        waitUntil: "networkidle", timeout: 90000,
      });
      const { configuration } = await page.evaluate(async () =>
        (await fetch("/api/v1/site-context/", { cache: "no-store" })).json());
      assert.equal(configuration.theme, "custom", "Choose a Site with Custom enabled");
      assert.equal(await page.locator("[data-public-site]").getAttribute("data-theme"), "custom");
      for (const [selector, key] of [
        ["[data-site-header]", "dark"], ["footer[data-site-footer]", "dark"],
        ["body", "background"],
      ]) {
        const actual = await page.locator(selector).evaluate(el => getComputedStyle(el).backgroundColor);
        const rgb = configuration.colors[key].slice(1).match(/../g).map(x => parseInt(x, 16));
        assert.equal(actual, "rgb(" + rgb.join(", ") + ")", selector);
      }
      console.log(width, "px: saved Custom palette matches public header, footer and background");
      await page.close();
    }
  } finally {
    await browser.close();
  }
}
check().catch(error => { console.error(error); process.exitCode = 1; });
