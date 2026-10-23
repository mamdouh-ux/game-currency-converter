/**
 * Price parsing and formatting.
 * Pure functions: shared by content scripts, the popup, the background worker and Node tests.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else (root.SEGC = root.SEGC || {}).money = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  // A run of digits with optional grouping characters, or Steam's "18,--" style.
  const NUMBER_TOKEN = /\d[\d.,\u00a0\u202f '’]*(?:--)?/;
  const GROUP_CHARS = /[\u00a0\u202f '’]/g;

  /**
   * Extract a numeric amount from display text such as "$1,299.99", "18,--€",
   * "1 234,56 руб." or "₺ 1.234,56".
   *
   * opts.decimal / opts.thousand: the currency's known separators. When given they
   * are trusted; otherwise the separator is inferred from the text.
   * opts.places: the currency's minor-unit digits (used for inference, default 2).
   *
   * Returns a finite number, or null when no amount can be identified reliably.
   */
  function parseAmount(text, opts = {}) {
    if (typeof text !== "string") return null;
    const match = text.match(NUMBER_TOKEN);
    if (!match) return null;
    // Trim trailing separators/spaces captured by the greedy token ("12.99, " -> "12.99").
    let token = match[0].replace(/[.,\u00a0\u202f '’]+$/, "");
    token = token.replace(/--$/, "00");
    // "-$5.00" / "- 5,00€": a minus sign shortly before the number.
    const negative = /[-−][^\d\-−]{0,4}$/.test(text.slice(0, match.index));

    let decimal = opts.decimal;
    let thousand = opts.thousand;
    if (!decimal) {
      ({ decimal, thousand } = inferSeparators(token, opts.places ?? 2));
    }

    let cleaned = token.replace(GROUP_CHARS, "");
    if (thousand && thousand !== decimal && !/\s/.test(thousand)) {
      cleaned = cleaned.split(thousand).join("");
    }
    if (decimal && decimal !== ".") {
      // Any other separator left over is not part of this currency's format.
      const parts = cleaned.split(decimal);
      if (parts.length > 2) return null;
      cleaned = parts.join(".");
    }
    if ((cleaned.match(/\./g) || []).length > 1) return null;
    if (!/^\d+(\.\d+)?$/.test(cleaned)) return null;

    const value = Number(cleaned);
    if (!Number.isFinite(value)) return null;
    return negative ? -value : value;
  }

  function inferSeparators(token, places) {
    const stripped = token.replace(GROUP_CHARS, "");
    const lastDot = stripped.lastIndexOf(".");
    const lastComma = stripped.lastIndexOf(",");
    if (lastDot === -1 && lastComma === -1) return { decimal: ".", thousand: "," };
    if (lastDot !== -1 && lastComma !== -1) {
      return lastDot > lastComma
        ? { decimal: ".", thousand: "," }
        : { decimal: ",", thousand: "." };
    }
    const sep = lastDot !== -1 ? "." : ",";
    const count = stripped.split(sep).length - 1;
    const tail = stripped.slice(stripped.lastIndexOf(sep) + 1);
    // "1,234,567" or "1.234" (3 trailing digits, currency has != 3 decimals) => grouping.
    if (count > 1 || (tail.length === 3 && places !== 3)) {
      return { decimal: sep === "." ? "," : ".", thousand: sep };
    }
    return { decimal: sep, thousand: sep === "." ? "," : "." };
  }

  /**
   * Format an amount.
   * spec (optional) is a Steam-style format object from the currency tables:
   *   { places, symbolFormat, thousand, decimal, right, suffix, hidePlacesWhenZero }
   * Without a spec, Intl is used with the ISO code ("CZK 1,234.56").
   */
  function formatMoney(amount, code, spec, opts = {}) {
    if (!Number.isFinite(amount)) return "";
    // opts.places overrides the currency's usual decimals (0 for whole-number estimates).
    const places = Number.isInteger(opts.places) ? opts.places : undefined;
    if (spec) return formatWithSpec(amount, code, places === undefined ? spec : { ...spec, places });
    try {
      return new Intl.NumberFormat("en-US", {
        style: "currency",
        currency: code,
        currencyDisplay: "code",
        ...(places !== undefined && { minimumFractionDigits: places, maximumFractionDigits: places }),
      })
        .format(amount)
        .replace(/\u00a0/g, " ");
    } catch (_) {
      return `${groupDigits(amount.toFixed(places ?? 2), ",", ".")} ${code}`;
    }
  }

  function formatWithSpec(amount, code, spec) {
    const places = Number.isInteger(spec.places) ? spec.places : 2;
    let fixed = Math.abs(amount).toFixed(places);
    if (spec.hidePlacesWhenZero && /\.0+$/.test(fixed)) fixed = fixed.replace(/\.0+$/, "");
    const number = groupDigits(fixed, spec.thousand ?? ",", spec.decimal ?? ".");
    const symbol = spec.symbolFormat ?? `${code} `;
    let out = spec.right ? number + symbol : symbol + number;
    if (spec.suffix) out += spec.suffix;
    return (amount < 0 ? "-" : "") + out;
  }

  function groupDigits(fixed, thousand, decimal) {
    const [int, frac] = fixed.split(".");
    const grouped = int.replace(/\B(?=(\d{3})+(?!\d))/g, thousand);
    return frac !== undefined ? grouped + decimal + frac : grouped;
  }

  // Safe in both normal and "u" (unicode) regex mode.
  function escapeRegExp(text) {
    return text.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&").replace(/\s+/g, "\\s*");
  }

  /**
   * Regex source matching a price in one currency, with strict symbol boundaries:
   * "$" never matches inside "R$", "A$", "CDN$" or "$U". Use with the "u" flag.
   * Group 1 (symbol before) or group 2 (symbol after) holds the number.
   */
  function priceRegexSource(symbols, code) {
    const sym = symbols.map(escapeRegExp).join("|");
    const num = "\\d[\\d.,\\u00a0\\u202f ']*(?:--)?";
    const tail = code ? `(?:\\s*${escapeRegExp(code)})?` : "";
    return (
      `(?<![\\p{L}$])(?:${sym})(?![\\p{L}])\\s*(-?${num})${tail}` +
      `|(?<![\\d.,])(-?${num})${tail}\\s*(?:${sym})(?![\\p{L}$])`
    );
  }

  /**
   * Find the first price written in a given currency inside `text`.
   * symbols: e.g. ["$", "USD"]. A symbol only counts when it is not part of another
   * currency's symbol ("R$", "A$", "$U", "CDN$" are not "$").
   * Returns { amount, match, index } or null.
   */
  function findPrice(text, { symbols, decimal, thousand, places } = {}) {
    if (typeof text !== "string" || !symbols?.length) return null;
    const m = text.match(new RegExp(priceRegexSource(symbols), "u"));
    if (!m) return null;
    const amount = parseAmount(m[1] ?? m[2], { decimal, thousand, places });
    if (amount === null) return null;
    return { amount, match: m[0].trim(), index: m.index };
  }

  return { parseAmount, formatMoney, inferSeparators, findPrice, priceRegexSource, escapeRegExp };
});
