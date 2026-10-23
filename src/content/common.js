/**
 * Shared content-script state: settings, rates, detected Steam currency and helpers
 * that turn one source amount into display text. Used by the Steam and SteamDB scripts.
 */
(function (root) {
  const SEGC = (root.SEGC = root.SEGC || {});
  const { money, rates, convert, settings: Settings } = SEGC;

  const state = {
    settings: Settings.normalize(null),
    table: null, // USD-based table incl. custom currencies
    rawTable: null,
    custom: {},
    detected: null, // Steam store: { currency, country, region, at }
    localDetection: null, // user's local country/currency guess from setup
    ready: false,
  };
  const listeners = new Set();

  function log(...args) {
    console.debug("[Game Currency Converter]", ...args);
  }

  async function sendMessage(message) {
    try {
      return await chrome.runtime.sendMessage(message);
    } catch (error) {
      // Happens when the extension was reloaded/updated while this page stayed open.
      log("background unavailable:", error?.message);
      return null;
    }
  }

  async function load() {
    const stored = await chrome.storage.local.get([Settings.STORAGE_KEY, "detected", "customCurrencies", "rateTable", "localDetection"]);
    state.settings = Settings.normalize(stored[Settings.STORAGE_KEY]);
    state.detected = stored.detected || null;
    state.localDetection = stored.localDetection || null;
    state.custom = stored.customCurrencies || {};
    state.rawTable = stored.rateTable || null;
    if (!state.rawTable) {
      // Nothing cached yet: wait for the first rates.
      const response = await sendMessage({ type: "get-rates" });
      if (response?.table) state.rawTable = response.table;
    } else if (rates.needsRefresh(state.rawTable, Date.now())) {
      // Use the cached rates now; the refreshed table arrives via storage.onChanged.
      sendMessage({ type: "get-rates" });
    }
    state.table = rates.withCustomCurrencies(state.rawTable, state.custom);
    state.ready = true;
  }

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== "local") return;
    let changed = false;
    if (changes[Settings.STORAGE_KEY]) {
      state.settings = Settings.normalize(changes[Settings.STORAGE_KEY].newValue);
      changed = true;
    }
    if (changes.rateTable) {
      state.rawTable = changes.rateTable.newValue || null;
      changed = true;
    }
    if (changes.customCurrencies) {
      state.custom = changes.customCurrencies.newValue || {};
      changed = true;
    }
    if (changes.localDetection) {
      state.localDetection = changes.localDetection.newValue || null;
      changed = true;
    }
    if (changes.detected) {
      state.detected = changes.detected.newValue || null;
      changed = true;
    }
    if (!changed) return;
    state.table = rates.withCustomCurrencies(state.rawTable, state.custom);
    listeners.forEach((fn) => fn(changes));
  });

  function onChange(fn) {
    listeners.add(fn);
  }

  /** Steam-style format spec for a currency code (Steam currencies + custom ones), if known. */
  function formatSpec(code) {
    const info = typeof CURRENCY_INFORMATIONS !== "undefined" ? CURRENCY_INFORMATIONS.find((c) => c.abbr === code) : null;
    if (info?.format) return info.format;
    const custom = state.custom[code];
    if (custom) {
      return { places: custom.places || 2, symbolFormat: `${custom.symbol || code} `, suffix: ` ${code}`, thousand: ",", decimal: "." };
    }
    return null;
  }

  /** places: optional override of the currency's decimals (0 for rounded estimates). */
  function format(amount, code, places = null) {
    return money.formatMoney(amount, code, formatSpec(code), { places: places ?? undefined });
  }

  /**
   * The user's Steam pricing region id ("USD-LATAM", "EUR"…): the setting, or for "auto"
   * the region Steam reported, or the one implied by the user's country.
   */
  function steamRegionId() {
    const s = state.settings.steamdbRegion;
    if (s !== "auto") return s;
    if (state.detected?.region) return state.detected.region;
    const d = state.localDetection;
    return SEGC.regions.steamRegionForCountry(d?.country, d?.currency) || "USD";
  }

  /** The currency Steam charges this user in. */
  function sourceCurrency() {
    const s = state.settings.sourceCurrency;
    return s === "auto" ? state.detected?.currency || null : s;
  }

  /**
   * Convert an amount. Returns { ok, text, title, result } or { ok: false, reason }.
   * opts.from overrides the source currency (SteamDB knows each price's currency).
   */
  function convertAmount(amount, opts = {}) {
    const from = opts.from || sourceCurrency();
    const to = state.settings.targetCurrency;
    const result = convert.estimate(amount, {
      from,
      to,
      table: state.table,
      settings: state.settings,
      now: Date.now(),
      applyCommission: opts.applyCommission !== false,
    });
    if (!result.ok) return result;
    const shown = convert.displayAmount(result.value, state.settings.rounding, convert.prefersWholeUnits(to, state.table));
    const text = format(shown.value, to, shown.places);
    // Mention rounding only when it changed the amount (not for an exact 525.00 -> 525).
    let title = convert.explain(result, format, shown.value !== result.value ? text : null);
    if (opts.historical) {
      title += "\nHistorical price: converted at TODAY's rate, not the rate on that date.";
    }
    // Non-breaking spaces keep "CZK 486" on one line in narrow table cells.
    return { ok: true, text: text.replace(/ /g, "\u00a0"), title, result };
  }

  /** Why nothing is converted right now (for logging and the popup). */
  function blockedReason() {
    if (!state.settings.enabled) return "disabled";
    const from = sourceCurrency();
    if (!from) return "unknown-source";
    const r = convert.resolveRate({ from, to: state.settings.targetCurrency, table: state.table, settings: state.settings, now: Date.now() });
    return r.ok ? null : r.reason;
  }

  SEGC.page = { state, load, onChange, format, formatSpec, convertAmount, sourceCurrency, steamRegionId, blockedReason, sendMessage, log };
})(globalThis);
