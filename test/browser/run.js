/**
 * Real-browser tests: loads the unpacked extension into Chrome (or Brave) with a throwaway
 * profile and checks conversions on local fixture pages and, optionally, live Steam pages.
 *
 *   node test/browser/run.js              fixtures only (offline, deterministic)
 *   node test/browser/run.js --live       also live Steam pages (needs internet)
 *   node test/browser/run.js --browser=brave
 *   node test/browser/run.js --headed     watch it run
 *   node test/browser/run.js --extension=dist/unpacked   test the built package
 */
const path = require("node:path");
const fs = require("node:fs");
const { launch } = require("./harness");
const { serveFixtures } = require("./fixture-server");

const args = process.argv.slice(2);
const opt = (name) => args.find((a) => a.startsWith(`--${name}`));
const browserName = opt("browser")?.split("=")[1] || "chrome";
const LIVE = !!opt("live");
const OUT = path.join(__dirname, "output");
fs.mkdirSync(OUT, { recursive: true });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const results = [];
function check(name, ok, detail = "") {
  results.push({ name, ok, detail });
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? `  — ${detail}` : ""}`);
}

// Fixed, fresh test rates so expected values are exact.
const TEST_TABLE = (now) => ({
  base: "USD",
  rates: { USD: 1, XTS: 50, CZK: 22, EUR: 0.9, GBP: 0.8, RUB: 80, TRY: 40, MXN: 18, BRL: 5 },
  provider: "test",
  providerLabel: "Test rates",
  providerUpdatedAt: now - 3600e3,
  fetchedAt: now,
});

async function setStorage(h, values) {
  await h.worker.evaluate((v) => chrome.storage.local.set(v), values);
}
async function getStorage(h, keys) {
  return h.worker.evaluate((k) => chrome.storage.local.get(k), keys);
}
async function patchSettings(h, patch) {
  const { settings } = await getStorage(h, ["settings"]);
  await setStorage(h, { settings: { ...settings, ...patch } });
}

async function main() {
  // --extension=<folder> tests a built package (e.g. dist/unpacked) instead of the source tree.
  const extensionPath = opt("extension") ? path.resolve(opt("extension").split("=")[1]) : undefined;
  const h = await launch({ browser: browserName, headless: !opt("headed"), ...(extensionPath && { extensionPath }) });
  console.log(`Browser: ${browserName} ${await h.browser.version()}  extension ${h.extensionId}`);
  const server = await serveFixtures();

  // Let the install-time rate refresh finish, then pin deterministic rates.
  for (let i = 0; i < 40; i++) {
    const s = await getStorage(h, ["rateStatus"]);
    if (s.rateStatus) break;
    await sleep(250);
  }
  const live = await getStorage(h, ["rateTable", "rateStatus", "settings", "localDetection"]);
  const target = live.settings?.targetCurrency;
  check("rates fetched from a live provider on install", !!live.rateTable?.rates?.[target], live.rateTable ? `${live.rateTable.provider}: 1 USD = ${live.rateTable.rates[target]} ${target}` : JSON.stringify(live.rateStatus));
  const d = live.localDetection;
  check(
    "new install: target currency = detected local currency, setup pending",
    d && (d.confidence === "none" ? target === "USD" : target === d.currency) && live.settings.setupDone === false,
    `detected ${d?.country} → ${d?.currency} (${d?.confidence}: ${d?.reason}); target ${target}`
  );
  check("new install: no assumed bank commission", live.settings?.commissionPct === 0);
  const welcome = (await h.browser.pages()).some((p) => p.url().includes("/src/options/options.html?welcome=1"));
  check("new install: setup page opened once", welcome);
  // Suites below use a user who shows prices in XTS (the ISO 4217 test currency) with a 5% bank fee, LATAM USD on SteamDB.
  const baseSettings = { ...live.settings, targetCurrency: "XTS", commissionPct: 5, steamdbRegion: "USD-LATAM", setupDone: true, targetCurrencySource: "user" };

  const ctx = { h, server, check, sleep, setStorage, getStorage, patchSettings, OUT, TEST_TABLE, browserName };
  const suites = fs.readdirSync(path.join(__dirname, "suites")).filter((f) => f.endsWith(".js") && (!opt("only") || f.includes(opt("only").split("=")[1]))).sort();
  for (const file of suites) {
    const suite = require(path.join(__dirname, "suites", file));
    if (suite.live && !LIVE) continue;
    console.log(`\n# ${suite.name}`);
    // Reset to known state before each suite.
    await setStorage(h, { rateTable: TEST_TABLE(Date.now()), settings: baseSettings, customCurrencies: {} });
    try {
      await suite.run(ctx);
    } catch (error) {
      check(`${suite.name}: completed without error`, false, error.stack?.split("\n").slice(0, 3).join(" | "));
    }
  }

  await server.close();
  await h.close();
  const failed = results.filter((r) => !r.ok);
  console.log(`\n${results.length - failed.length}/${results.length} checks passed (${browserName}).`);
  fs.writeFileSync(path.join(OUT, `results-${browserName}.json`), JSON.stringify(results, null, 2));
  process.exit(failed.length ? 1 : 0);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
