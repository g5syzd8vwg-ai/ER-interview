// Cross-browser acceptance for Firefox and WebKit: synthetic four-module lifecycle only.
import assert from "node:assert/strict";
import { firefox, webkit } from "playwright";

const browserName = process.env.PW_BROWSER;
const browserType = browserName === "firefox" ? firefox : browserName === "webkit" ? webkit : null;
assert.ok(browserType, "PW_BROWSER must be firefox or webkit");
const baseUrl = process.env.UNIFIED_PWA_BASE_URL || "http://127.0.0.1:4173/unified.html";
const browser = await browserType.launch({ headless: true });
const context = await browser.newContext({ viewport: { width: 1365, height: 900 } });
const page = await context.newPage();
const errors = [];
page.on("pageerror", error => errors.push(error.message));

async function visible(selector) {
  await page.locator(selector).waitFor({ state: "visible", timeout: 20000 });
}
async function waitSaved() {
  await page.waitForFunction(() => {
    const status = document.querySelector("#save-status")?.textContent || "";
    return status.startsWith("Saved ");
  }, { timeout: 15000 });
}

try {
  await page.goto(baseUrl, { waitUntil: "domcontentloaded" });
  await visible("#vault-form");
  await page.locator("#vault-passphrase").fill("cross-browser-synthetic-passphrase");
  await page.locator("#vault-submit").click();
  await visible("#app-screen");

  const modules = [
    { id: "CE", profile: "CE_INITIAL" },
    { id: "EOW", profile: "2E_WATCH" },
    { id: "OOW", profile: "OOW_SECOND_OFFICER" },
    { id: "MST", profile: "MST_RANK_SELECTION", rank: "Chief Officer", purpose: "Promotion" }
  ];
  for (const item of modules) {
    await page.locator(`.module-button[data-module="${item.id}"]`).click();
    await visible("#selection-panel");
    await page.locator("#profile-select").selectOption(item.profile);
    if (item.rank) {
      await page.locator("#rank-select").selectOption(item.rank);
      assert.equal(await page.locator("#purpose-select").inputValue(), "Promotion");
    }
    await page.locator("#create-interview").click();
    await visible("#editor-view");
    const candidate = `CrossBrowser ${browserName} ${item.id}`;
    await page.locator('[data-path="candidate.name"]').fill(candidate);
    await waitSaved();
    await page.locator("#editor-back").click();
    await visible("#dashboard-view");
    await page.locator("#register-search").fill(candidate);
    const row = page.locator("#register-list .register-row").filter({ hasText: candidate });
    await row.waitFor({ state: "visible", timeout: 15000 });
    await row.locator("[data-open-record]").click();
    await visible("#editor-view");
    assert.equal(await page.locator('[data-path="candidate.name"]').inputValue(), candidate);
    await page.locator("#editor-back").click();
    await visible("#dashboard-view");
  }
  await page.locator("#register-search").fill("");
  await page.waitForFunction(() => document.querySelectorAll("#register-list .register-row").length === 4);
  assert.equal(await page.locator("#register-list .register-row").count(), 4);
  assert.deepEqual(errors, [], "Uncaught browser errors: " + errors.join(" | "));
  console.log(JSON.stringify({ browser: browserName, modules: modules.map(item => item.id), records: 4, pageErrors: errors.length }));
} finally {
  await context.close();
  await browser.close();
}
