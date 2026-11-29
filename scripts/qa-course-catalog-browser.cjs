const { chromium } = require(process.env.UOG_QA_PLAYWRIGHT_ROOT || "/tmp/course-pw/node_modules/playwright-core");

(async () => {
  const browser = await chromium.launch({
    executablePath: process.env.UOG_QA_BROWSER || "/usr/bin/chromium",
    headless: true,
    args: ["--no-sandbox"],
  });
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  page.setDefaultTimeout(30000);

  const publicResponse = await page.request.get(process.env.UOG_QA_PUBLIC_API || "http://localhost/api/v1/sites/public/3/course-catalog/");
  if (publicResponse.status() !== 200) throw new Error(`Public catalog status ${publicResponse.status()}`);
  const publicJson = await publicResponse.json();
  if (!Array.isArray(publicJson.results) || typeof publicJson.count !== "number") {
    throw new Error("Public catalog pagination shape is invalid");
  }

  await page.goto(process.env.UOG_QA_ADMIN_BASE || "http://localhost/admin", { waitUntil: "domcontentloaded" });
  await page.goto((process.env.UOG_QA_ADMIN_BASE || "http://localhost/admin") + "/sites/3/admin/course-catalog/settings", { waitUntil: "domcontentloaded" });
  const protectedAdminUrl = page.url();
  if (!protectedAdminUrl.includes("/admin")) {
    throw new Error(`Unexpected Course Catalog admin redirect ${protectedAdminUrl}`);
  }
  await page.goto((process.env.UOG_QA_ADMIN_BASE || "http://localhost/admin") + "/sites/3/admin/course-catalog", { waitUntil: "domcontentloaded" });
  const programAdminUrl = page.url();

  await page.goto(process.env.UOG_QA_ADMIN_BASE || "http://localhost/admin", { waitUntil: "domcontentloaded" });
  const adminTitle = await page.title();
  console.log(JSON.stringify({
    publicStatus: publicResponse.status(),
    publicCount: publicJson.count,
    protectedAdminUrl,
    programAdminUrl,
    adminTitle,
  }));
  await browser.close();
})().catch((error) => {
  console.error(error.stack || error.message);
  process.exit(1);
});
