const { chromium } = require(process.env.UOG_QA_PLAYWRIGHT_ROOT || "/tmp/course-pw/node_modules/playwright-core");

(async () => {
  const browser = await chromium.launch({
    executablePath: process.env.UOG_QA_BROWSER || "/usr/bin/chromium",
    headless: true,
    args: ["--no-sandbox"],
  });
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  page.setDefaultTimeout(30000);

  const publicResponse = await page.request.get("http://backend:8000/api/v1/sites/public/3/course-catalog/");
  if (publicResponse.status() !== 200) throw new Error(`Public catalog status ${publicResponse.status()}`);
  const publicJson = await publicResponse.json();
  if (!Array.isArray(publicJson.results) || typeof publicJson.count !== "number") {
    throw new Error("Public catalog pagination shape is invalid");
  }

  await page.goto("http://frontend-admin:3000/admin/sites/3/admin/course-catalog/settings", { waitUntil: "domcontentloaded" });
  const protectedAdminUrl = page.url();
  if (!protectedAdminUrl.includes("/admin")) {
    throw new Error(`Unexpected Course Catalog admin redirect ${protectedAdminUrl}`);
  }

  await page.goto("http://frontend-admin:3000/admin", { waitUntil: "domcontentloaded" });
  const adminTitle = await page.title();
  console.log(JSON.stringify({
    publicStatus: publicResponse.status(),
    publicCount: publicJson.count,
    protectedAdminUrl,
    adminTitle,
  }));
  await browser.close();
})().catch((error) => {
  console.error(error.stack || error.message);
  process.exit(1);
});
