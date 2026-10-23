// Regenerates the README screenshots from the real settings page (live rates):
//   docs/images/setup.png     first-run setup with the detected currency
//   docs/images/settings.png  the popup afterwards
// Usage: node scripts/screenshot-settings.js
const path = require("node:path");
const { launch } = require("../test/browser/harness");

(async () => {
  const h = await launch({});
  for (let i = 0; i < 40; i++) {
    const { rateTable } = await h.worker.evaluate(() => chrome.storage.local.get("rateTable"));
    if (rateTable) break;
    await new Promise((r) => setTimeout(r, 250));
  }
  // Example user (not taken from this computer): lives in Czechia, Steam charges in EUR.
  await h.worker.evaluate(async () => {
    const { settings } = await chrome.storage.local.get("settings");
    await chrome.storage.local.set({
      detected: { currency: "EUR", country: "CZ", region: "EUR", at: Date.now() },
      localDetection: { country: "CZ", currency: "CZK", confidence: "high", reason: "time zone", signals: { timeZone: { value: "Europe/Prague", country: "CZ" }, languages: { value: ["cs-CZ"], countries: ["CZ"] } }, at: Date.now() },
      settings: { ...settings, targetCurrency: "CZK", targetCurrencySource: "detected", setupDone: false, commissionPct: 0 },
    });
  });
  const shot = async (name) => {
    const page = await h.browser.newPage();
    await page.setViewport({ width: 400, height: 900, deviceScaleFactor: 2 });
    await page.goto(`chrome-extension://${h.extensionId}/src/options/options.html`);
    await new Promise((r) => setTimeout(r, 800));
    const out = path.join(__dirname, "..", "docs", "images", name);
    await page.screenshot({ path: out, fullPage: true });
    console.log("wrote", out);
    await page.close();
  };
  await shot("setup.png"); // fresh install: setup card visible
  await h.worker.evaluate(async () => {
    const { settings } = await chrome.storage.local.get("settings");
    await chrome.storage.local.set({ settings: { ...settings, setupDone: true } });
  });
  await shot("settings.png");
  await h.close();
})();
