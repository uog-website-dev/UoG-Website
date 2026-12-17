const fs = require("node:fs");
const path = require("node:path");
const assert = require("node:assert/strict");
const { chromium } = require(path.join(process.env.UOG_QA_TOOLS || path.resolve(__dirname, "..", "scripts", "perf"), "node_modules", "playwright-core"));

const evidenceDir = path.resolve(__dirname, "..", "docs", "qa", "P0-COURSE-011");
fs.mkdirSync(evidenceDir, { recursive: true });

const stableId = "11111111-1111-1111-1111-111111111111";
const directory = {
  count: 1,
  page: 1,
  page_size: 20,
  next: null,
  previous: null,
  results: [{
    stable_id: stableId,
    slug: "computer-science",
    code: "CS101",
    title: "Computer Science",
    summary: "Build software and computational systems.",
    academic_level: "UNDERGRADUATE",
    degree_award: "Bachelor of Science",
    duration_unit: "YEARS",
    duration_value: 4,
    study_modes: ["FULL_TIME"],
    organization: { id: 7, code: "CS", name: "Computer Science", type: "DEPARTMENT" },
  }],
  filters: {
    colleges: [{ id: 3, code: "COL", name: "College of Informatics" }],
    departments: [{ id: 7, code: "CS", name: "Computer Science" }],
    degree_levels: [{ value: "UNDERGRADUATE", label: "Undergraduate" }],
    study_modes: [{ value: "FULL_TIME", label: "Full Time" }],
    sorts: [{ value: "TITLE_ASC", label: "Title Asc" }],
  },
};

const detail = {
  ...directory.results[0],
  overview: "A published undergraduate Program.",
  curriculum: {
    label: "Curriculum 2026",
    effective_academic_year: "2026/27",
    total_ects: "240",
    current: true,
  },
};

(async () => {
  const browser = await chromium.launch({
    executablePath: process.env.UOG_QA_BROWSER || "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
    headless: true,
    args: ["--no-proxy-server", "--host-resolver-rules=MAP www.uog.local 127.0.0.1"],
  });
  const results = [];
  try {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page = await context.newPage();
    page.setDefaultTimeout(30000);
    const apiCalls = [];

    await page.route(/\/api\/v1\/site-context\/course-catalog/, async (route) => {
      const url = new URL(route.request().url());
      apiCalls.push(url.pathname + url.search);
      if (url.pathname.endsWith(`/programs/${stableId}/`)) {
        await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(detail) });
      } else {
        await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(directory) });
      }
    });

    const response = await page.goto("http://www.uog.local:3001/academics", {
      waitUntil: "domcontentloaded",
      timeout: 60000,
    });
    console.log("stage: route-loaded");
    assert(response && response.status() < 400, `Academics route returned ${response?.status()}`);
    await page.getByRole("heading", { name: "Academic Programs", exact: true }).waitFor();
    console.log("stage: heading-loaded");
    await page.getByRole("heading", { name: "Computer Science", exact: true }).waitFor();
    console.log("stage: card-loaded");

    await page.getByRole("textbox", { name: "Search Programs" }).focus();
    assert.equal(
      await page.getByRole("textbox", { name: "Search Programs" }).evaluate((element) => document.activeElement === element),
      true,
      "search control must receive keyboard focus",
    );
    let reachedApply = false;
    for (let index = 0; index < 12; index++) {
      await page.keyboard.press("Tab");
      reachedApply = await page.evaluate(() => document.activeElement?.textContent?.trim() === "Apply filters");
      if (reachedApply) break;
    }
    assert.equal(reachedApply, true, "keyboard Tab traversal must reach Apply filters");

    for (const viewport of [
      { name: "desktop", width: 1440, height: 900 },
      { name: "tablet", width: 768, height: 1024 },
      { name: "mobile", width: 390, height: 844 },
    ]) {
      await page.setViewportSize({ width: viewport.width, height: viewport.height });
      console.log(`stage: viewport-${viewport.name}`);
      await page.getByRole("heading", { name: "Computer Science", exact: true }).waitFor();
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 2);
      assert.equal(overflow, false, `horizontal overflow at ${viewport.width}px`);
      await page.screenshot({
        path: path.join(evidenceDir, `ac09-${viewport.name}.png`),
        fullPage: true,
      });
      results.push({
        id: `AC09-${viewport.name}`,
        status: "PASS",
        width: viewport.width,
        detail: "No horizontal overflow; responsive card layout rendered.",
      });
    }

    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("http://www.uog.local:3001/academics", { waitUntil: "domcontentloaded" });
    const cardLink = page.getByRole("link", { name: "Computer Science", exact: true });
    await cardLink.focus();
    assert.equal(await cardLink.evaluate((element) => document.activeElement === element), true, "card link must receive keyboard focus");
    await page.keyboard.press("Enter");
    await page.waitForURL(new RegExp(`/academics/programs/${stableId}$`));
    await page.getByRole("heading", { name: "Computer Science", exact: true }).waitFor();
    await page.getByText(/Effective 2026\/27/).waitFor();
    results.push({
      id: "AC09-keyboard-detail",
      status: "PASS",
      detail: "Card link received focus, Enter opened the stable UUID detail route.",
    });

    await context.close();
  } catch (error) {
    results.push({ id: "AC09-browser-e2e", status: "FAIL", detail: String(error?.message || error).slice(0, 4000) });
  } finally {
    await browser.close();
  }

  const report = {
    run: "P0-COURSE-011",
    date: new Date().toISOString(),
    ac: "AC09",
    results,
  };
  fs.writeFileSync(path.join(evidenceDir, "ac09-browser-results.json"), JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
  if (results.some((result) => result.status !== "PASS")) process.exitCode = 1;
})();
