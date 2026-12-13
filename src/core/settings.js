/**
 * Settings schema, defaults, validation and migration.
 * Everything is stored under one chrome.storage.local key: "settings".
 * Saved values are never replaced by defaults: normalize() only fills in what is missing.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else (root.SEGC = root.SEGC || {}).settings = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  const STORAGE_KEY = "settings";
  const SCHEMA_VERSION = 1;

  const DEFAULTS = Object.freeze({
    schema: SCHEMA_VERSION,
    enabled: true,
    // Currency prices are shown in. New installs replace this with the detected local
    // currency during setup; "USD" is only the last-resort fallback.
    targetCurrency: "USD",
    // How targetCurrency was chosen: "detected" (setup guess), "user", "default", "migrated".
    targetCurrencySource: "default",
    // False until the user has confirmed or changed the first-run currency guess.
    setupDone: false,
    // Steam: "auto" follows the currency the Steam store charges you in.
    sourceCurrency: "auto",
    // SteamDB: which regional price is "yours". "auto" = the region Steam reports for you.
    steamdbRegion: "auto",
    // Bank / card foreign-exchange commission, added on top of the rate. Default: none.
    commissionPct: 0,
    // Optional fixed rate for one currency pair (1 `from` = `value` `to`).
    manualRate: Object.freeze({ enabled: false, from: "USD", to: "USD", value: null }),
    // "both": original and estimate together. "converted": estimate only.
    display: "both",
    sites: Object.freeze({ steamStore: true, steamCommunity: true, steamdb: true, epic: true, ggdeals: true, gog: true }),
    // GG.deals: also show the user's own Steam regional price next to its Steam offer.
    ggdealsSteamPrice: true,
    // Add estimates next to prices shown by other extensions (Augmented Steam, SteamDB).
    thirdParty: false,
    // "auto": whole units for low-value currencies (JPY, INR, KRW…), cents otherwise.
    // "whole": always round up to whole units. "exact": always two decimals.
    rounding: "auto",
  });

  const CODE = /^[A-Z0-9]{2,8}$/;
  const SOURCES = ["detected", "user", "default", "migrated"];

  function clampPct(v, fallback) {
    const n = typeof v === "string" ? Number(v.trim().replace(",", ".")) : v;
    if (typeof n !== "number" || !Number.isFinite(n)) return fallback;
    return Math.min(100, Math.max(0, Math.round(n * 1000) / 1000));
  }

  function positiveOrNull(v) {
    const n = typeof v === "string" ? Number(v.trim().replace(",", ".")) : v;
    return typeof n === "number" && Number.isFinite(n) && n > 0 ? n : null;
  }

  function bool(v, fallback) {
    return typeof v === "boolean" ? v : fallback;
  }

  /** Return a complete, valid settings object; unknown or invalid values fall back to defaults. */
  function normalize(raw) {
    const s = raw && typeof raw === "object" ? raw : {};
    const d = DEFAULTS;
    const manual = s.manualRate && typeof s.manualRate === "object" ? s.manualRate : {};
    const sites = s.sites && typeof s.sites === "object" ? s.sites : {};
    const upper = (v, fb) => (typeof v === "string" && CODE.test(v.toUpperCase()) ? v.toUpperCase() : fb);
    return {
      schema: SCHEMA_VERSION,
      enabled: bool(s.enabled, d.enabled),
      targetCurrency: upper(s.targetCurrency, d.targetCurrency),
      targetCurrencySource: SOURCES.includes(s.targetCurrencySource) ? s.targetCurrencySource : d.targetCurrencySource,
      setupDone: bool(s.setupDone, d.setupDone),
      sourceCurrency: s.sourceCurrency === "auto" ? "auto" : upper(s.sourceCurrency, d.sourceCurrency),
      steamdbRegion:
        s.steamdbRegion === "auto" || (typeof s.steamdbRegion === "string" && /^[A-Z]{3}(-[A-Z]{3,5})?$/.test(s.steamdbRegion))
          ? s.steamdbRegion
          : d.steamdbRegion,
      commissionPct: clampPct(s.commissionPct, d.commissionPct),
      manualRate: {
        enabled: bool(manual.enabled, false) && positiveOrNull(manual.value) !== null,
        from: upper(manual.from, d.manualRate.from),
        to: upper(manual.to, d.manualRate.to),
        value: positiveOrNull(manual.value),
      },
      display: s.display === "converted" ? "converted" : "both",
      sites: {
        steamStore: bool(sites.steamStore, d.sites.steamStore),
        steamCommunity: bool(sites.steamCommunity, d.sites.steamCommunity),
        steamdb: bool(sites.steamdb, d.sites.steamdb),
        epic: bool(sites.epic, d.sites.epic),
        ggdeals: bool(sites.ggdeals, d.sites.ggdeals),
        gog: bool(sites.gog, d.sites.gog),
      },
      ggdealsSteamPrice: bool(s.ggdealsSteamPrice, d.ggdealsSteamPrice),
      thirdParty: bool(s.thirdParty, d.thirdParty),
      rounding: ["auto", "whole", "exact"].includes(s.rounding) ? s.rounding : d.rounding,
    };
  }

  /** Bring a stored settings object up to date (fills in new fields, keeps every saved value). */
  function migrate(stored) {
    if (!stored || typeof stored !== "object") return null;
    return normalize(stored);
  }

  /**
   * Build settings from the original Steam Currency Converter's storage keys
   * (converterActive, targetCurrency, baseStoreCurrency, taxValue).
   * Only used when no "settings" object exists yet.
   */
  function fromUpstream(old) {
    const o = old || {};
    if (typeof o.targetCurrency !== "string" && o.taxValue === undefined && typeof o.converterActive !== "boolean") return null;
    const migrated = { targetCurrencySource: "migrated", setupDone: true };
    if (typeof o.converterActive === "boolean") migrated.enabled = o.converterActive;
    if (typeof o.targetCurrency === "string") migrated.targetCurrency = o.targetCurrency;
    if (o.taxValue !== undefined && o.taxValue !== "" && o.taxValue !== null) {
      const pct = clampPct(o.taxValue, null);
      if (pct !== null) migrated.commissionPct = pct;
    }
    // baseStoreCurrency was auto-detected and overwritten upstream; start in "auto".
    return normalize(migrated);
  }

  /** First-run settings for a new user, from a locale-detect result. */
  function forNewUser(detection) {
    const confident = detection && detection.currency && detection.confidence !== "none";
    return normalize({
      targetCurrency: confident ? detection.currency : DEFAULTS.targetCurrency,
      targetCurrencySource: confident ? "detected" : "default",
      setupDone: false,
    });
  }

  return { STORAGE_KEY, SCHEMA_VERSION, DEFAULTS, normalize, migrate, fromUpstream, forNewUser };
});
