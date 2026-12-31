/** Read-only checks against a Site with all four public portals enabled. */
const assert = require("node:assert/strict");
const { chromium } = require("./perf/node_modules/playwright-core");
const origin = process.env.PORTAL_ORIGIN || "http://localhost";
const axe = process.env.AXE_PATH || ".git/task-data/release-tools/node_modules/axe-core/axe.min.js";
const routes = [
  "uogpay", "gebeya", "events", "whoswho", "whoswho/apply", "gebeya/checkout",
  "gebeya/cart", "gebeya/products", "gebeya/orders", "uogpay/services", "uogpay/payments",
  "uogpay/verify", "whoswho/directory", "whoswho/track",
];

(async () => {
  const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL || "chrome" });
  let failures = 0;
  try {
    for (const width of [320, 1280, 390, 768]) {
      const page = await browser.newPage({ viewport: { width, height: 850 }, reducedMotion: "reduce" });
      // Exercise all screens at the extremes and each landing page at phone/tablet widths.
      for (const route of routes.filter(path => width === 320 || width === 1280 || !path.includes("/"))) {
        try {
          const response = await page.goto(new URL(route, origin).href, { waitUntil: "domcontentloaded", timeout: 90000 });
          assert.equal(response.status(), 200);
          await page.locator("main[data-service-portal] h1").first().waitFor({ timeout: 12000 });
          await page.waitForLoadState("networkidle", {timeout: 45000});
          assert.equal(await page.getByRole("heading",{level:1}).count(),1,"Expected one visible page heading");
          if (route === "uogpay" || route === "gebeya") {
            const search = page.getByRole("search").getByRole("button", {name:"Search"}).first();
            assert(await search.evaluate(button=>{
              const range = document.createRange();
              range.selectNodeContents(button);
              return range.getBoundingClientRect().height < 1.8 * parseFloat(getComputedStyle(button).fontSize);
            }), "Search button wrapped across lines");
          }
          if (width < 900) {
            const toggle = page.locator("header button[aria-expanded]");
            await toggle.focus({timeout:3000});
            await page.keyboard.press("Enter");
            await page.locator('header button[aria-expanded=true]').waitFor({timeout:3000});
            await page.keyboard.press("Tab");
            assert(await page.locator("header nav a:focus").count(), "Menu link did not receive focus");
            await page.keyboard.press("Escape");
            assert(await page.locator('header button[aria-expanded=false]:focus').count(), "Menu did not restore focus");
          }
          await page.addScriptTag({path: axe});
          const result = await page.evaluate(async () => {
            const scan = await window.axe.run({runOnly:{type:"tag",values:["wcag2a","wcag2aa","wcag21aa","wcag22aa","best-practice"]}});
            return {
              overflow: document.documentElement.scrollWidth - innerWidth,
              violations: scan.violations.map(v => [v.id,v.nodes.slice(0,3).map(n => n.target)]),
              manual: scan.incomplete.map(v => v.id)
            };
          });
          console.log(width,route,JSON.stringify(result));
          if (result.overflow > 1 || result.violations.length) failures++;
        } catch (error) {
          failures++;
          console.error(width,route,error.message);
        }
      }
      await page.close();
    }
  } finally {
    await browser.close();
  }
  process.exitCode = failures ? 1 : 0;
})();
