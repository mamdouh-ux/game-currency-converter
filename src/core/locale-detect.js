/**
 * Privacy-friendly guess of the user's country and local currency, used ONLY to pre-fill
 * the target currency during first-time setup. No network requests, no permissions:
 *
 *  - Time zone (Intl): set by the operating system from where the user lives. A VPN does
 *    not change it. Primary signal.
 *  - Browser language region ("ar-EG", "en-GB"): supporting signal only. Many people use
 *    "en-US" regardless of where they live, so it never overrides the time zone.
 *
 * Store countries (Steam/Epic account or IP region) are deliberately not used: they follow
 * accounts and VPNs, not residence.
 *
 * Returns { country, currency, confidence: "high"|"medium"|"low"|"none", signals, reason }.
 */
(function (root, factory) {
  const geo = typeof module === "object" && module.exports ? require("./geo-data.js") : root.SEGC.geoData;
  const api = factory(geo);
  if (typeof module === "object" && module.exports) module.exports = api;
  else (root.SEGC = root.SEGC || {}).localeDetect = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function (geo) {
  const { TZ_COUNTRY, COUNTRY_CURRENCY } = geo;

  /**
   * "ar-EG" -> "EG"; "zh-Hant-TW" -> "TW"; "en" -> null; "es-419" (Latin America) -> null.
   * Only a region written in the tag counts; "en" alone says nothing about the user.
   */
  function regionOf(tag) {
    try {
      const region = new Intl.Locale(String(tag)).region;
      return region && /^[A-Z]{2}$/.test(region) ? region : null;
    } catch (_) {
      return null;
    }
  }

  function detect({ timeZone, languages } = {}) {
    const tzCountry = TZ_COUNTRY[timeZone] || null;
    const langRegions = [...new Set((languages || []).map(regionOf).filter(Boolean))];
    const signals = { timeZone: { value: timeZone || null, country: tzCountry }, languages: { value: languages || [], countries: langRegions } };
    const result = (country, confidence, reason) => ({
      country,
      currency: country ? COUNTRY_CURRENCY[country] || null : null,
      confidence: country && COUNTRY_CURRENCY[country] ? confidence : "none",
      signals,
      reason,
    });

    if (tzCountry) {
      const tzCurrency = COUNTRY_CURRENCY[tzCountry];
      if (langRegions.includes(tzCountry)) return result(tzCountry, "high", "time zone and browser language agree");
      if (langRegions.some((r) => COUNTRY_CURRENCY[r] === tzCurrency)) return result(tzCountry, "high", "time zone and browser language use the same currency");
      if (!langRegions.length) return result(tzCountry, "high", "time zone");
      // Disagreement, e.g. Asia/Tokyo with "en-US": the time zone wins, but say so.
      return result(tzCountry, "medium", "time zone (browser language suggests another country)");
    }
    if (langRegions.length === 1) return result(langRegions[0], "low", "browser language only (time zone unknown)");
    return result(null, "none", langRegions.length ? "browser languages point to several countries" : "no usable signal");
  }

  /** Detect using the current environment (page, popup or service worker). */
  function detectHere() {
    let timeZone = null;
    try {
      timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    } catch (_) {}
    const nav = typeof navigator !== "undefined" ? navigator : {};
    const languages = nav.languages?.length ? [...nav.languages] : nav.language ? [nav.language] : [];
    return detect({ timeZone, languages });
  }

  function currencyForCountry(country) {
    return COUNTRY_CURRENCY[String(country || "").toUpperCase()] || null;
  }

  function countries() {
    return Object.keys(COUNTRY_CURRENCY);
  }

  return { detect, detectHere, regionOf, currencyForCountry, countries };
});
