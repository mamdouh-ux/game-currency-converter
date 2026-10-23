/**
 * Steam pricing regions.
 *
 * Several Steam regions charge in U.S. dollars at different price points
 * (e.g. Argentina is in "LATAM - U.S. Dollar", not the U.S. price). A region id is either
 * a Steam currency code ("EUR") or "USD-<REGION>".
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else (root.SEGC = root.SEGC || {}).regions = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  const USD_REGION_COUNTRIES = {
    // Source: Steam's regional pricing as mirrored by SteamDB's own extension.
    "USD-MENA": ["BH", "DZ", "EG", "IQ", "JO", "LB", "LY", "MA", "OM", "PS", "SD", "TN", "TR", "YE"],
    "USD-LATAM": ["AR", "BO", "BZ", "EC", "GT", "GY", "HN", "NI", "PA", "PY", "SR", "SV", "VE"],
    "USD-CIS": ["AM", "AZ", "GE", "KG", "MD", "TJ", "TM", "UZ"],
    "USD-SASIA": ["BD", "BT", "NP", "PK", "LK"],
  };

  // SteamDB identifies each Steam currency/region by a country code (data-cc / ?cc=).
  const STEAMDB_CC = {
    EUR: "eu", GBP: "uk", CHF: "ch", PLN: "pl", RUB: "ru", UAH: "ua", KZT: "kz", NOK: "no",
    BRL: "br", MXN: "mx", CAD: "ca", CLP: "cl", PEN: "pe", COP: "co", UYU: "uy", CRC: "cr",
    AUD: "au", NZD: "nz", JPY: "jp", CNY: "cn", HKD: "hk", TWD: "tw", KRW: "kr", SGD: "sg",
    MYR: "my", IDR: "id", PHP: "ph", THB: "th", VND: "vn", INR: "in", ZAR: "za", SAR: "sa",
    AED: "ae", QAR: "qa", KWD: "kw", ILS: "il",
  };

  const REGIONS = [
    { id: "USD-MENA", currency: "USD", label: "MENA – U.S. Dollar", steamdb: "tr" },
    { id: "USD", currency: "USD", label: "United States – U.S. Dollar", steamdb: "us" },
    { id: "USD-LATAM", currency: "USD", label: "LATAM – U.S. Dollar", steamdb: "ar" },
    { id: "USD-CIS", currency: "USD", label: "CIS – U.S. Dollar", steamdb: "az" },
    { id: "USD-SASIA", currency: "USD", label: "South Asia – U.S. Dollar", steamdb: "pk" },
    ...[
      ["EUR", "Euro"], ["GBP", "British Pound"], ["CHF", "Swiss Franc"], ["PLN", "Polish Zloty"],
      ["RUB", "Russian Ruble"], ["UAH", "Ukrainian Hryvnia"], ["KZT", "Kazakhstani Tenge"],
      ["NOK", "Norwegian Krone"], ["BRL", "Brazilian Real"], ["MXN", "Mexican Peso"],
      ["CAD", "Canadian Dollar"], ["CLP", "Chilean Peso"], ["PEN", "Peruvian Sol"],
      ["COP", "Colombian Peso"], ["UYU", "Uruguayan Peso"], ["CRC", "Costa Rican Colón"],
      ["AUD", "Australian Dollar"], ["NZD", "New Zealand Dollar"], ["JPY", "Japanese Yen"],
      ["CNY", "Chinese Yuan"], ["HKD", "Hong Kong Dollar"], ["TWD", "Taiwan Dollar"],
      ["KRW", "South Korean Won"], ["SGD", "Singapore Dollar"], ["MYR", "Malaysian Ringgit"],
      ["IDR", "Indonesian Rupiah"], ["PHP", "Philippine Peso"], ["THB", "Thai Baht"],
      ["VND", "Vietnamese Dong"], ["INR", "Indian Rupee"], ["ZAR", "South African Rand"],
      ["SAR", "Saudi Riyal"], ["AED", "U.A.E. Dirham"], ["QAR", "Qatari Riyal"],
      ["KWD", "Kuwaiti Dinar"], ["ILS", "Israeli New Shekel"],
    ].map(([currency, name]) => ({ id: currency, currency, label: name, steamdb: STEAMDB_CC[currency] })),
  ];

  function getRegion(id) {
    return REGIONS.find((r) => r.id === id) || null;
  }

  /** Steam pricing region for a country that is charged in `currency`. */
  function regionForCountry(country, currency) {
    if (currency !== "USD") return currency || null;
    const cc = String(country || "").toUpperCase();
    for (const [id, list] of Object.entries(USD_REGION_COUNTRIES)) {
      if (list.includes(cc)) return id;
    }
    return "USD";
  }

  /**
   * Best guess of the Steam pricing region for a country when Steam itself has not told us:
   * USD regions by country list, else the country's own currency if Steam sells in it,
   * else plain USD. `localCurrency` is the country's currency (from geo data).
   */
  function steamRegionForCountry(country, localCurrency) {
    const cc = String(country || "").toUpperCase();
    for (const [id, list] of Object.entries(USD_REGION_COUNTRIES)) if (list.includes(cc)) return id;
    if (localCurrency && REGIONS.some((r) => r.id === localCurrency)) return localCurrency;
    return cc ? "USD" : null;
  }

  /** Region for a SteamDB currency code ("tr" -> MENA – U.S. Dollar). */
  function regionForSteamdbCc(cc) {
    return REGIONS.find((r) => r.steamdb === String(cc || "").toLowerCase()) || null;
  }

  return { REGIONS, USD_REGION_COUNTRIES, getRegion, regionForCountry, regionForSteamdbCc, steamRegionForCountry };
});
