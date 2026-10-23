/**
 * Exchange-rate providers, validation, cross rates and freshness.
 *
 * A "rate table" is always USD-based:
 *   { base: "USD", rates: { JPY: 152.3, EUR: 0.86, ... }, provider, providerUpdatedAt, fetchedAt }
 * Any pair is derived as rates[to] / rates[from].
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else (root.SEGC = root.SEGC || {}).rates = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  const HOUR = 60 * 60 * 1000;

  // Refresh cached rates after this long (providers publish roughly daily).
  const REFRESH_AFTER_MS = 6 * HOUR;
  // Rates older than this are shown with a "stale" warning.
  const STALE_AFTER_MS = 72 * HOUR;
  // Rates older than this are not used at all.
  const EXPIRED_AFTER_MS = 30 * 24 * HOUR;

  const PROVIDERS = [
    {
      id: "open.er-api",
      label: "ExchangeRate-API (open access)",
      homepage: "https://www.exchangerate-api.com",
      url: "https://open.er-api.com/v6/latest/USD",
      normalize(data) {
        if (data?.result !== "success" || data?.base_code !== "USD") return null;
        return {
          rates: data.rates,
          providerUpdatedAt: secondsToMs(data.time_last_update_unix),
        };
      },
    },
    {
      // Same data as the jsDelivr copy below; this mirror is usually a day fresher.
      id: "currency-api",
      label: "fawazahmed0 currency-api",
      homepage: "https://github.com/fawazahmed0/exchange-api",
      url: "https://latest.currency-api.pages.dev/v1/currencies/usd.json",
      normalize: normalizeCurrencyApi,
    },
    {
      id: "currency-api-jsdelivr",
      label: "fawazahmed0 currency-api (jsDelivr)",
      homepage: "https://github.com/fawazahmed0/exchange-api",
      url: "https://cdn.jsdelivr.net/npm/@fawazahmed0/currency-api@latest/v1/currencies/usd.json",
      normalize: normalizeCurrencyApi,
    },
    {
      // European Central Bank reference rates. Fewer currencies (about 30), used last.
      id: "frankfurter",
      label: "Frankfurter (European Central Bank)",
      homepage: "https://frankfurter.dev",
      url: "https://api.frankfurter.dev/v1/latest?base=USD",
      normalize(data) {
        if (data?.base !== "USD" || !data?.rates) return null;
        return {
          rates: { ...data.rates, USD: 1 },
          providerUpdatedAt: dateToMs(data.date),
        };
      },
    },
  ];

  function normalizeCurrencyApi(data) {
    const raw = data?.usd;
    if (!raw || typeof raw !== "object") return null;
    const rates = {};
    for (const [code, value] of Object.entries(raw)) {
      // The API also lists crypto/metals in lowercase; keep 3-letter codes only.
      if (/^[a-z]{3}$/.test(code)) rates[code.toUpperCase()] = value;
    }
    return { rates, providerUpdatedAt: dateToMs(data.date) };
  }

  function secondsToMs(s) {
    return Number.isFinite(s) && s > 0 ? s * 1000 : null;
  }

  function dateToMs(d) {
    if (typeof d !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(d)) return null;
    const ms = Date.parse(`${d}T00:00:00Z`);
    return Number.isFinite(ms) ? ms : null;
  }

  function isValidRate(value) {
    return typeof value === "number" && Number.isFinite(value) && value > 0;
  }

  /**
   * Validate a provider payload and build a rate table.
   * Invalid individual entries are dropped; the table is rejected if it is empty,
   * lacks USD, or has fewer than `minCurrencies` usable entries.
   */
  function buildTable(provider, data, now, minCurrencies = 20) {
    const normalized = provider.normalize(data);
    if (!normalized || !normalized.rates || typeof normalized.rates !== "object") return null;
    const rates = {};
    for (const [code, value] of Object.entries(normalized.rates)) {
      if (/^[A-Z]{3}$/.test(code) && isValidRate(value)) rates[code] = value;
    }
    rates.USD = 1;
    if (Object.keys(rates).length < minCurrencies) return null;
    const providerUpdatedAt = normalized.providerUpdatedAt ?? now;
    // Reject tables the provider itself says are ancient, or dated in the future.
    if (now - providerUpdatedAt > EXPIRED_AFTER_MS) return null;
    if (providerUpdatedAt - now > 2 * 24 * HOUR) return null;
    return {
      base: "USD",
      rates,
      provider: provider.id,
      providerLabel: provider.label,
      providerHomepage: provider.homepage,
      providerUpdatedAt,
      fetchedAt: now,
    };
  }

  /** Market rate for 1 `from` in `to`, or null if either side is unknown. */
  function crossRate(table, from, to) {
    if (!table?.rates) return null;
    if (from === to) return 1;
    const f = table.rates[from];
    const t = table.rates[to];
    if (!isValidRate(f) || !isValidRate(t)) return null;
    return t / f;
  }

  /** Age of the data: the provider's own timestamp when known, else when we fetched it. */
  function ageMs(table, now) {
    if (!table) return Infinity;
    const at = table.providerUpdatedAt ?? table.fetchedAt;
    return Number.isFinite(at) ? Math.max(0, now - at) : Infinity;
  }

  /** "fresh" | "stale" | "expired" | "missing" */
  function freshness(table, now) {
    if (!table?.rates) return "missing";
    const age = ageMs(table, now);
    if (age > EXPIRED_AFTER_MS) return "expired";
    if (age > STALE_AFTER_MS) return "stale";
    return "fresh";
  }

  function needsRefresh(table, now) {
    if (!table?.fetchedAt) return true;
    return now - table.fetchedAt > REFRESH_AFTER_MS;
  }

  /**
   * Add user-defined currencies ("1 BMC = 5.69 USD") to a table as derived rates.
   * Returns a new table; the cached one is never modified.
   */
  function withCustomCurrencies(table, custom) {
    if (!table?.rates || !custom || typeof custom !== "object") return table;
    const extra = {};
    for (const [code, c] of Object.entries(custom)) {
      const base = table.rates[c?.baseCurrency];
      if (isValidRate(base) && isValidRate(Number(c?.rate))) extra[code] = base / Number(c.rate);
    }
    return { ...table, rates: { ...table.rates, ...extra } };
  }

  return {
    PROVIDERS,
    withCustomCurrencies,
    REFRESH_AFTER_MS,
    STALE_AFTER_MS,
    EXPIRED_AFTER_MS,
    buildTable,
    crossRate,
    freshness,
    needsRefresh,
    ageMs,
    isValidRate,
  };
});
