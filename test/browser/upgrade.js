/**
 * Update-in-place test: installs the current code labelled as an older version, saves a
 * user's choices, then replaces the folder with the current version and reloads it the way
 * "Load unpacked" / the reload button does. Every setting must survive and no first-run
 * setup may appear.
 *
 *   node test/browser/upgrade.js [--browser=brave]
 */
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const puppeteer = require("puppeteer-core");

const ROOT = path.resolve(__dirname, "../..");
const browserName = (process.argv.find((a) => a.startsWith("--browser=")) || "--browser=chrome").split("=")[1];
const EXE = {
  chrome: "C:/Program Files/Google/Chrome/Application/chrome.exe",
  brave: "C:/Program Files/BraveSoftware/Brave-Browser/Application/brave.exe",
}[browserName];
const OLD_VERSION = "2.99.0";

const results = [];
const check = (name, ok, detail = "") => {
  results.push(ok);
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? `  — ${detail}` : ""}`);
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function copyCurrent(dir, version) {
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(dir, { recursive: true });
  for (const item of ["manifest.json", "LICENSE", "NOTICE.md", "src"]) fs.cpSync(path.join(ROOT, item), path.join(dir, item), { recursive: true });
  if (version) {
    const m = JSON.parse(fs.readFileSync(path.join(dir, "manifest.json"), "utf8"));
    m.version = version;
    fs.writeFileSync(path.join(dir, "manifest.json"), JSON.stringify(m, null, 2));
  }
}

async function launch(extDir, profile) {
  const b = await puppeteer.launch({ executablePath: EXE, headless: true, pipe: true, userDataDir: profile, enableExtensions: [extDir], args: ["--no-first-run"] });
  const sw = await b.waitForTarget((t) => t.type() === "service_worker" && t.url().endsWith("/src/background.js"), { timeout: 15000 });
  return { b, worker: await sw.worker(), id: new URL(sw.url()).host };
}

(async () => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), "gcc-upgrade-"));
  const extDir = path.join(base, "extension");
  const profile = path.join(base, "profile");
  copyCurrent(extDir, OLD_VERSION);

  // 1) "Older" version, with a user's saved choices.
  const s = await launch(extDir, profile);
  await sleep(1500);
  await s.worker.evaluate(async () => {
    const { settings } = await chrome.storage.local.get("settings");
    await chrome.storage.local.set({
      settings: { ...settings, targetCurrency: "CZK", targetCurrencySource: "user", setupDone: true, commissionPct: 2.5, steamdbRegion: "EUR", display: "converted", thirdParty: true, rounding: "exact", sites: { ...settings.sites, steamCommunity: false } },
      customCurrencies: { BMC: { name: "Big Mac", symbol: "🍔", rate: 5.69, baseCurrency: "USD", places: 2 } },
    });
  });
  for (const p of await s.b.pages()) if (p.url().includes("welcome=1")) await p.close();
  const oldId = s.id;
  console.log(`installed ${OLD_VERSION}, id ${oldId}`);

  // 2) Update in place: new files in the same folder, loaded again (= reload button).
  copyCurrent(extDir);
  await s.b.installExtension(extDir);
  await sleep(2500);
  const popup = await s.b.newPage(); // wakes the new background worker
  await popup.goto(`chrome-extension://${s.id}/src/options/options.html`);
  await sleep(2500);
  const sw = s.b.targets().filter((t) => t.type() === "service_worker" && t.url().endsWith("/src/background.js")).pop();
  const worker = await sw.worker();
  await popup.close();
  const after = await worker.evaluate(() => chrome.storage.local.get(null));
  const manifest = await worker.evaluate(() => chrome.runtime.getManifest());
  const pages = (await s.b.pages()).map((p) => p.url());
  const a = after.settings;

  check("same extension ID after the update", new URL(sw.url()).host === oldId);
  check(`updated ${OLD_VERSION} → ${manifest.version}`, manifest.version !== OLD_VERSION && manifest.name === "Game Currency Converter");
  check("browser reported an update", after.lastInstall?.reason === "update" && after.lastInstall?.previousVersion === OLD_VERSION, JSON.stringify(after.lastInstall));
  check("currency kept", a.targetCurrency === "CZK" && a.targetCurrencySource === "user");
  check("commission kept", a.commissionPct === 2.5);
  check("SteamDB region kept", a.steamdbRegion === "EUR");
  check("display, rounding, third-party and site switches kept", a.display === "converted" && a.rounding === "exact" && a.thirdParty === true && a.sites.steamCommunity === false);
  check("no setup screen after the update", a.setupDone === true && !pages.some((u) => u.includes("welcome=1")), pages.join(", "));
  check("custom currencies kept", after.customCurrencies?.BMC?.name === "Big Mac");
  await s.b.close();
  fs.rmSync(base, { recursive: true, force: true });
  const failed = results.filter((r) => !r).length;
  console.log(`\n${results.length - failed}/${results.length} update checks passed (${browserName}).`);
  process.exit(failed ? 1 : 0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
