const test = require("node:test");
const assert = require("node:assert/strict");
const { detect, regionOf, currencyForCountry } = require("../../src/core/locale-detect.js");

test("regionOf: only explicit regions", () => {
  assert.equal(regionOf("ar-SA"), "SA");
  assert.equal(regionOf("en-GB"), "GB");
  assert.equal(regionOf("zh-Hant-TW"), "TW");
  assert.equal(regionOf("en"), null);
  assert.equal(regionOf("es-419"), null);
  assert.equal(regionOf("not a tag!!"), null);
});

test("country examples from the brief map to their local currency", () => {
  const cases = {
    "Asia/Riyadh": ["SA", "SAR"], "Asia/Dubai": ["AE", "AED"],
    "Europe/London": ["GB", "GBP"], "America/New_York": ["US", "USD"], "Europe/Berlin": ["DE", "EUR"],
    "Europe/Istanbul": ["TR", "TRY"], "Asia/Tokyo": ["JP", "JPY"], "Asia/Kolkata": ["IN", "INR"],
    "America/Toronto": ["CA", "CAD"], "Australia/Sydney": ["AU", "AUD"],
  };
  for (const [tz, [cc, cur]] of Object.entries(cases)) {
    const r = detect({ timeZone: tz, languages: [] });
    assert.deepEqual([r.country, r.currency, r.confidence], [cc, cur, "high"], tz);
  }
});

test("legacy time zone names browsers still report", () => {
  assert.equal(detect({ timeZone: "Asia/Calcutta" }).currency, "INR");
  assert.equal(detect({ timeZone: "Asia/Saigon" }).currency, "VND");
  assert.equal(detect({ timeZone: "Europe/Kiev" }).currency, "UAH");
});

test("countries sharing a currency", () => {
  assert.equal(detect({ timeZone: "Europe/Paris" }).currency, "EUR");
  assert.equal(detect({ timeZone: "Europe/Madrid" }).currency, "EUR");
  assert.equal(detect({ timeZone: "Europe/Oslo" }).currency, "NOK", "Oslo is not Berlin's EUR");
  assert.equal(detect({ timeZone: "America/Panama" }).currency, "USD");
});

test("browser language differing from the country (e.g. en-US in Japan)", () => {
  const r = detect({ timeZone: "Asia/Tokyo", languages: ["en-US", "en"] });
  assert.equal(r.country, "JP", "time zone wins over en-US");
  assert.equal(r.confidence, "medium", "but the disagreement lowers confidence");
  const agree = detect({ timeZone: "Asia/Tokyo", languages: ["ja-JP", "en-US"] });
  assert.equal(agree.confidence, "high");
  const sameCurrency = detect({ timeZone: "Europe/Berlin", languages: ["fr-FR"] });
  assert.equal(sameCurrency.confidence, "high", "different country, same currency (EUR)");
});

test("unknown or ambiguous signals never produce a confident guess", () => {
  assert.equal(detect({ timeZone: "UTC", languages: [] }).confidence, "none");
  assert.equal(detect({ timeZone: "Etc/GMT+3", languages: ["en"] }).confidence, "none");
  assert.equal(detect({ timeZone: "UTC", languages: ["de-DE", "en-US"] }).confidence, "none", "two countries");
  const one = detect({ timeZone: "UTC", languages: ["ja-JP", "ja"] });
  assert.deepEqual([one.country, one.confidence], ["JP", "low"]);
  assert.equal(detect({}).confidence, "none");
});

test("VPN-like situations: only the time zone matters, nothing network-based", () => {
  // A VPN changes the IP, not the time zone or browser language: same input, same answer.
  const a = detect({ timeZone: "Asia/Riyadh", languages: ["ar-SA"] });
  assert.deepEqual([a.country, a.currency], ["SA", "SAR"]);
});

test("currencyForCountry", () => {
  assert.equal(currencyForCountry("cz"), "CZK");
  assert.equal(currencyForCountry("XX"), null);
});
