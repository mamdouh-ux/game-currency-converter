/* Background service worker: first-run setup, settings migration, exchange rates, Steam currency lookup. */
if (typeof importScripts === "function") {
  // Chrome (service worker). Firefox loads these through manifest "background.scripts".
  importScripts("./core/rates.js", "./core/settings.js", "./core/geo-data.js", "./core/locale-detect.js");
}

const { rates: Rates, settings: Settings, localeDetect: LocaleDetect } = globalThis.SEGC;
const RATE_KEY = "rateTable";
const RATE_STATUS_KEY = "rateStatus";

/* ---------- settings ---------- */

async function loadSettings() {
  const { [Settings.STORAGE_KEY]: raw } = await chrome.storage.local.get(Settings.STORAGE_KEY);
  return Settings.normalize(raw);
}

/**
 * Bring stored settings up to date. Returns true for a brand-new user.
 * - Existing settings (any schema): migrated, every saved value kept.
 * - Settings of the original Steam Currency Converter: converted once.
 * - Nothing stored: first-run defaults with the detected local currency (setup pending).
 */
async function migrateSettings() {
  const all = await chrome.storage.local.get(null);
  if (all[Settings.STORAGE_KEY]) {
    await chrome.storage.local.set({ [Settings.STORAGE_KEY]: Settings.migrate(all[Settings.STORAGE_KEY]) });
    return false;
  }
  const upstream = Settings.fromUpstream(all);
  if (upstream) {
    await chrome.storage.local.set({ [Settings.STORAGE_KEY]: upstream });
    // Drop upstream keys that are replaced by "settings" / "rateTable".
    await chrome.storage.local.remove([
      "converterActive", "targetCurrency", "baseStoreCurrency", "taxValue", "currency",
      "updateALLDate", "updateTRYDate", "updateARSDate", "loginStatus",
    ]);
    return false;
  }
  // New user: guess the local currency from the time zone (no network, no permissions).
  const d = LocaleDetect.detectHere();
  await chrome.storage.local.set({
    [Settings.STORAGE_KEY]: Settings.forNewUser(d),
    localDetection: { country: d.country, currency: d.currency, confidence: d.confidence, reason: d.reason, signals: d.signals, at: Date.now() },
  });
  return true;
}

/* ---------- exchange rates ---------- */

let inFlight = null;

/**
 * Fetch a fresh USD-based table. Providers are tried in order; a table is only accepted
 * if it contains every currency in `required`.
 */
async function fetchRates(required) {
  const errors = [];
  for (const provider of Rates.PROVIDERS) {
    try {
      const response = await fetch(provider.url, { cache: "no-store", credentials: "omit" });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const table = Rates.buildTable(provider, await response.json(), Date.now());
      if (!table) throw new Error("invalid data");
      const missing = required.filter((c) => !table.rates[c]);
      if (missing.length) throw new Error(`no rate for ${missing.join(", ")}`);
      return { table, errors };
    } catch (error) {
      errors.push(`${provider.id}: ${error?.message || error}`);
    }
  }
  return { table: null, errors };
}

async function requiredCurrencies() {
  const s = await loadSettings();
  const { detected, customCurrencies } = await chrome.storage.local.get(["detected", "customCurrencies"]);
  const codes = new Set(["USD"]);
  const add = (c) => c && /^[A-Z]{3}$/.test(c) && codes.add(c);
  const custom = customCurrencies?.[s.targetCurrency];
  // A custom currency (e.g. "Big Mac") is priced in a real base currency.
  add(custom ? custom.baseCurrency : s.targetCurrency);
  add(s.sourceCurrency === "auto" ? detected?.currency : s.sourceCurrency);
  return [...codes];
}

async function refreshRates({ force = false } = {}) {
  if (inFlight) return inFlight;
  inFlight = (async () => {
    const { [RATE_KEY]: cached } = await chrome.storage.local.get(RATE_KEY);
    if (!force && cached && !Rates.needsRefresh(cached, Date.now())) return cached;
    const { table, errors } = await fetchRates(await requiredCurrencies());
    const status = { lastAttemptAt: Date.now(), ok: !!table, errors };
    if (table) {
      await chrome.storage.local.set({ [RATE_KEY]: table, [RATE_STATUS_KEY]: status });
      return table;
    }
    // Keep the previous table; content scripts flag it as stale/expired by its age.
    await chrome.storage.local.set({ [RATE_STATUS_KEY]: status });
    console.warn("[Game Currency Converter] All exchange-rate providers failed:", errors);
    return cached || null;
  })();
  try {
    return await inFlight;
  } finally {
    inFlight = null;
  }
}

/* ---------- Steam store currency lookup (logged-out fallback) ---------- */

async function fetchSteamPriceCurrency(country) {
  if (!/^[A-Z]{2}$/.test(country || "")) return null;
  // Terraria: a paid app sold in every region; only its currency code is read.
  const url = `https://store.steampowered.com/api/appdetails/?appids=105600&cc=${country}&filters=price_overview`;
  const response = await fetch(url, { credentials: "omit" });
  if (!response.ok) return null;
  const data = await response.json();
  const code = data?.["105600"]?.data?.price_overview?.currency;
  return typeof code === "string" && /^[A-Z]{3}$/.test(code) ? code : null;
}

/**
 * A game's price in the user's own Steam country (used on GG.deals, which only shows
 * the price of its own region). Only the app ID and the 2-letter country are sent.
 * Results are cached for an hour in session storage (cleared when the browser closes).
 * Returns { currency, initial, final, discountPercent } in major units, { free: true },
 * { unavailable: true } or null on error.
 */
const STEAM_PRICE_TTL_MS = 60 * 60 * 1000;

async function fetchSteamAppPrice(appid, country) {
  if (!/^[0-9]{1,10}$/.test(String(appid)) || !/^[A-Z]{2}$/.test(country || "")) return null;
  const key = `steamPrice:${appid}:${country}`;
  const cached = (await chrome.storage.session.get(key))[key];
  if (cached && Date.now() - cached.at < STEAM_PRICE_TTL_MS) return cached.value;
  const url = `https://store.steampowered.com/api/appdetails/?appids=${appid}&cc=${country}&filters=price_overview,basic`;
  const response = await fetch(url, { credentials: "omit" });
  if (!response.ok) return null;
  const entry = (await response.json())?.[String(appid)];
  let value;
  if (!entry?.success) value = { unavailable: true };
  else if (entry.data?.is_free) value = { free: true };
  else {
    const p = entry.data?.price_overview;
    const ok = p && /^[A-Z]{3}$/.test(p.currency) && Number.isInteger(p.final) && p.final >= 0 && Number.isInteger(p.initial);
    value = ok
      ? { currency: p.currency, initial: p.initial / 100, final: p.final / 100, discountPercent: Number(p.discount_percent) || 0 }
      : { unavailable: true };
  }
  await chrome.storage.session.set({ [key]: { at: Date.now(), value } });
  return value;
}

/* ---------- messaging ---------- */

chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
  // Only accept messages from this extension's own pages and content scripts.
  if (sender.id !== chrome.runtime.id) return false;
  const run = async () => {
    switch (request?.type) {
      case "get-rates":
        return { table: await refreshRates() };
      case "refresh-rates":
        return { table: await refreshRates({ force: true }) };
      case "steam-currency":
        return { currency: await fetchSteamPriceCurrency(request.country) };
      case "steam-app-price":
        return { price: await fetchSteamAppPrice(request.appid, request.country) };
      default:
        return { error: "unknown message" };
    }
  };
  run()
    .then(sendResponse)
    .catch((error) => sendResponse({ error: error?.message || String(error) }));
  return true;
});

chrome.runtime.onInstalled.addListener(async (details) => {
  const isNewUser = await migrateSettings();
  await chrome.storage.local.set({ lastInstall: { reason: details.reason, previousVersion: details.previousVersion || null, version: chrome.runtime.getManifest().version, at: Date.now() } });
  // Show the one-time setup (currency confirmation) to new users only.
  if (isNewUser) chrome.tabs.create({ url: chrome.runtime.getURL("src/options/options.html?welcome=1") });
  refreshRates({ force: true });
});

// Updating an unpacked extension does not always fire onInstalled (e.g. files replaced
// while the browser was closed), so stored settings are also brought up to date whenever
// the worker starts. Only existing settings are migrated here; new users are set up by
// onInstalled.
(async () => {
  const { [Settings.STORAGE_KEY]: stored } = await chrome.storage.local.get(Settings.STORAGE_KEY);
  if (stored && (stored.schema || 1) < Settings.SCHEMA_VERSION) {
    await chrome.storage.local.set({ [Settings.STORAGE_KEY]: Settings.migrate(stored) });
  }
})();

chrome.runtime.onStartup?.addListener(() => refreshRates());

// Settings that change which currencies are needed trigger a refresh check.
chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== "local") return;
  if (changes[Settings.STORAGE_KEY] || changes.detected) refreshIfMissingCurrencies();
});

async function refreshIfMissingCurrencies() {
  const { [RATE_KEY]: table } = await chrome.storage.local.get(RATE_KEY);
  const required = await requiredCurrencies();
  if (!table || required.some((c) => !table.rates?.[c])) refreshRates({ force: true });
}

chrome.commands.onCommand.addListener(async (command) => {
  if (command !== "toggle-prices") return;
  const s = await loadSettings();
  await chrome.storage.local.set({ [Settings.STORAGE_KEY]: { ...s, enabled: !s.enabled } });
});
