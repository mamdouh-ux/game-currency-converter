/**
 * The one place prices are converted.
 *
 *   estimate = amount × rate × (1 + commission% / 100)
 *
 * `rate` is the manual rate when one is set for this exact pair, otherwise the market
 * rate from the cached table. Nothing is converted when no valid rate exists.
 */
(function (root, factory) {
  const rates = typeof module === "object" && module.exports ? require("./rates.js") : root.SEGC.rates;
  const api = factory(rates);
  if (typeof module === "object" && module.exports) module.exports = api;
  else (root.SEGC = root.SEGC || {}).convert = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function (rates) {
  /**
   * Resolve the rate to use for a pair.
   * Returns { ok: true, rate, source: "manual"|"market"|"identity", freshness, table }
   * or { ok: false, reason }.
   */
  function resolveRate({ from, to, table, settings, now }) {
    if (!from || !to) return { ok: false, reason: "unknown-currency" };
    const manual = settings?.manualRate;
    if (manual?.enabled && manual.from === from && manual.to === to && rates.isValidRate(manual.value)) {
      return { ok: true, rate: manual.value, source: "manual", freshness: "manual" };
    }
    if (from === to) return { ok: true, rate: 1, source: "identity", freshness: "fresh" };
    const fresh = rates.freshness(table, now);
    if (fresh === "missing") return { ok: false, reason: "no-rates" };
    if (fresh === "expired") return { ok: false, reason: "rates-expired" };
    const rate = rates.crossRate(table, from, to);
    if (rate === null) return { ok: false, reason: "pair-unavailable" };
    return { ok: true, rate, source: "market", freshness: fresh };
  }

  /**
   * Convert one amount.
   * opts.applyCommission: false for balances/market values where no card charge happens.
   */
  function estimate(amount, { from, to, table, settings, now, applyCommission = true }) {
    if (typeof amount !== "number" || !Number.isFinite(amount)) return { ok: false, reason: "bad-amount" };
    const r = resolveRate({ from, to, table, settings, now });
    if (!r.ok) return r;
    const pct = applyCommission && from !== to ? Number(settings?.commissionPct) || 0 : 0;
    const value = amount * r.rate * (1 + pct / 100);
    if (!Number.isFinite(value)) return { ok: false, reason: "bad-amount" };
    return {
      ok: true,
      value,
      amount,
      from,
      to,
      rate: r.rate,
      rateSource: r.source,
      freshness: r.freshness,
      commissionPct: pct,
      provider: r.source === "market" ? table.providerLabel || table.provider : null,
      asOf: r.source === "market" ? table.providerUpdatedAt ?? table.fetchedAt : null,
    };
  }

  // "auto" rounding uses whole units when one unit of the currency is worth less than this
  // many US dollars (JPY, INR, KRW, HUF…). For EUR, GBP, CHF… cents still matter.
  const WHOLE_UNIT_MAX_USD = 0.1;

  /**
   * Whether "auto" rounding uses whole units for `currency`, given a USD-based table.
   * Unknown rates fall back to exact amounts.
   */
  function prefersWholeUnits(currency, table) {
    const perUsd = table?.rates?.[currency];
    return rates.isValidRate(perUsd) && 1 / perUsd < WHOLE_UNIT_MAX_USD;
  }

  /**
   * The value to display.
   * mode: "whole" (or true) rounds UP to whole units (132.21 -> 133; 525.00 stays 525) so
   * the estimate never understates the cost; "exact" (or false) keeps the currency's usual
   * decimals; "auto" is "whole" when wholeUnits is true, else "exact".
   * In "whole" mode amounts below 1 keep two decimals (rounded up), so 0.35 is not shown as 1.
   * Returns { value, places } where places is null for "the currency's usual decimals".
   */
  function displayAmount(value, mode, wholeUnits = false) {
    const whole = mode === true || mode === "whole" || (mode === "auto" && wholeUnits);
    if (!whole || !Number.isFinite(value)) return { value, places: null };
    if (value === 0) return { value: 0, places: 0 }; // never "-0"
    const sign = value < 0 ? -1 : 1;
    const abs = Math.abs(value);
    // The small epsilon stops float noise (e.g. 132.0000000001) from adding a whole unit.
    if (abs < 1) return { value: (sign * Math.ceil(abs * 100 - 1e-7)) / 100, places: 2 };
    return { value: sign * Math.ceil(abs - 1e-7), places: 0 };
  }

  /**
   * Human-readable explanation for a tooltip.
   * shown: the text displayed on the page, when it differs from the exact value (rounding).
   */
  function explain(result, fmt, shown) {
    if (!result?.ok) return "";
    const f = fmt || ((n, c) => `${n.toFixed(2)} ${c}`);
    const parts = [`${f(result.amount, result.from)} × ${trimRate(result.rate)}`];
    if (result.commissionPct) parts.push(`+ ${result.commissionPct}% bank commission`);
    const exact = f(result.value, result.to);
    let text = `≈ ${exact} = ${parts.join(" ")}`;
    if (shown && shown !== exact) text += `\nShown rounded up: ${shown}`;
    if (result.rateSource === "manual") text += `\nRate: your manual rate (1 ${result.from} = ${trimRate(result.rate)} ${result.to})`;
    else if (result.rateSource === "market") {
      const date = result.asOf ? new Date(result.asOf).toISOString().slice(0, 10) : "unknown date";
      text += `\nRate: market reference rate from ${result.provider}, ${date}`;
      if (result.freshness === "stale") text += " (STALE – could not refresh)";
    }
    text += "\nEstimate only – your bank's actual charge may differ.";
    return text;
  }

  function trimRate(r) {
    return r >= 100 ? r.toFixed(2) : r >= 1 ? r.toFixed(4) : r.toPrecision(4);
  }

  return { resolveRate, estimate, explain, displayAmount, prefersWholeUnits, WHOLE_UNIT_MAX_USD };
});
