// Run with playwright-core and Chrome against two assistant-enabled development hosts.
// Mock the assistant routes so no test can delete real conversations.
const { chromium } = require("playwright-core");
const assert = require("node:assert/strict");

(async () => {
  const browser = await chromium.launch({ channel: "chrome", headless: true });
  try {
    const page = await browser.newPage({ serviceWorkers: "block" });
    page.setDefaultTimeout(20000);
    const first = process.env.ASSISTANT_MAIN || "http://localhost";
    const second = process.env.ASSISTANT_CHILD || "http://aau-review.localhost";
    assert.notEqual(new URL(first).host, new URL(second).host);
    let failed = true;
    let expired = false;
    let saved = true;
    let release;
    const pending = new Promise(resolve => { release = resolve; });
    await page.route("**/api/assistant/**", async route => {
      const request = route.request();
      const url = new URL(request.url());
      const main = url.host === new URL(first).host;
      const title = main ? "Main transcript" : "Child transcript";
      const json = data => route.fulfill({ json: data });
      if (url.pathname.endsWith("/viewer")) return json({ signed_in: true, identity: "tester" });
      if (url.pathname.endsWith("/chat")) {
        await pending;
        return route.fulfill({ contentType: "text/event-stream", body: 'event: done\ndata: {"answer":"Delayed answer"}\n\n' }).catch(() => {});
      }
      if (!url.pathname.includes("/conversations")) return json({});
      if (expired) return route.fulfill({ status: 401, json: {} });
      if (request.method() === "DELETE") {
        if (failed) return route.fulfill({ status: 503, json: {} });
        saved = false;
        return route.fulfill({ status: 204 });
      }
      if (url.pathname.endsWith("/saved")) return json({ title, messages: [{ role: "assistant", content: title + " text" }] });
      return json(saved ? [{ id: "saved", title }] : []);
    });
    const button = name => page.getByRole("button", { name, exact: true });
    const history = button("Conversation history");
    const open = async host => {
      const ready = page.waitForResponse(r => r.url().endsWith("/api/assistant/appearance"));
      await page.goto(host, { waitUntil: "domcontentloaded", timeout: 60000 });
      await ready;
      await page.locator('[aria-controls="public-assistant-dialog"]').press("Enter");
      await history.click();
    };
    await open(first);
    const remove = button("Delete Main transcript");
    await remove.click();
    await page.getByText("Could not confirm deletion. Try again.").waitFor();
    failed = false;
    await remove.click();
    await remove.waitFor({ state: "hidden" });
    assert.equal(saved, false);
    saved = true;
    await open(second);
    await page.getByRole("button", { name: /^Child transcript/ }).click();
    await page.getByText("Child transcript text").waitFor();
    assert.equal(await page.getByText("Main transcript").count(), 0);
    await page.getByLabel("Message", { exact: true }).fill("Check the calendar");
    await button("Send message").click();
    await button("Stop generation").click();
    release();
    await button("Send message").waitFor();
    assert.equal(await page.getByText("Delayed answer").count(), 0);
    failed = true;
    await history.click();
    await button("Clear history").click();
    await page.getByText("Could not confirm deletion. Try again.").waitFor();
    failed = false;
    await button("Clear history").click();
    await button("Clear history").waitFor({ state: "hidden" });
    assert.equal(saved, false);
    expired = true;
    await history.click();
    await page.getByText("History is unavailable. Check your sign-in and permissions.").waitFor();
    console.log("Passed deletion retries, two hosts, cancellation and expired session");
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
