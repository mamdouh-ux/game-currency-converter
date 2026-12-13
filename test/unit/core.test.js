const test = require("node:test");
const assert = require("node:assert/strict");
const { parseAmount, formatMoney } = require("../../src/core/money.js");
const rates = require("../../src/core/rates.js");
const { estimate, resolveRate, explain } = require("../../src/core/convert.js");
const settings = require("../../src/core/settings.js");
const regions = require("../../src/core/regions.js");

const NOW = Date.parse("2026-10-23T12:00:00Z");
const table = {
  base: "USD",
  rates: { USD: 1, INR: 48.5, EUR: 0.86, CZK: 21.2, RUB: 80, UAH: 41.5, BRL: 5.4 },
  provider: "test",
  providerLabel: "Test Provider",
  providerUpdatedAt: NOW - 3 * 3600e3,
  fetchedAt: NOW - 3600e3,
};
// A user who shows prices in INR with a 5% bank commission (explicit, not a default).
const S = (over = {}) => settings.normalize({ targetCurrency: "INR", commissionPct: 5, ...over });
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, `${a} != ${b}`);

test("parseAmount: common Steam/SteamDB formats", () => {
  near(parseAmount("$19.99"), 19.99);
  near(parseAmount("$1,299.99"), 1299.99);
  near(parseAmount("59,99€"), 59.99);
  near(parseAmount("1.234,56€"), 1234.56);
  near(parseAmount("1 234,56 руб."), 1234.56);
  near(parseAmount("1\u00a0234,56 ₴"), 1234.56);
  near(parseAmount("¥ 1,234"), 1234);
  near(parseAmount("Rp 1.234.567"), 1234567);
  near(parseAmount("₩ 1,234,567"), 1234567);
  near(parseAmount("CDN$ 12.99 CAD"), 12.99);
  near(parseAmount("-$5.00"), -5);
  assert.equal(parseAmount("Free to Play"), null);
  assert.equal(parseAmount(""), null);
  assert.equal(parseAmount(undefined), null);
});

test("parseAmount: upstream #9 '18,--€' pricing", () => {
  near(parseAmount("18,--€"), 18);
  near(parseAmount("18.--€"), 18);
});

test("parseAmount: upstream #10/#15 RUB with and without dot", () => {
  near(parseAmount("27,11 руб."), 27.11);
  near(parseAmount("27,11 руб"), 27.11);
});

test("parseAmount: known separators are trusted (KWD has 3 decimals)", () => {
  near(parseAmount("1.234 KD", { decimal: ".", thousand: ",", places: 3 }), 1.234);
  near(parseAmount("1.234 KD", { places: 3 }), 1.234);
  near(parseAmount("1.234", { places: 2 }), 1234);
});

test("formatMoney: Intl for non-Steam currencies, spec for Steam style", () => {
  assert.equal(formatMoney(1050.256, "INR"), "INR 1,050.26");
  assert.equal(formatMoney(12.5, "CZK"), "CZK 12.50");
  assert.equal(formatMoney(70.82, "RON", { places: 2, symbolFormat: " RON", thousand: ".", decimal: ",", right: true }), "70,82 RON");
  assert.equal(formatMoney(1234.5, "BMC", { places: 2, symbolFormat: "🍔 ", suffix: " BMC" }), "🍔 1,234.50 BMC");
  assert.equal(formatMoney(5, "LONGCODE1"), "5.00 LONGCODE1");
  assert.equal(formatMoney(NaN, "INR"), "");
});

test("estimate: USD → INR with 5% commission", () => {
  const r = estimate(10, { from: "USD", to: "INR", table, settings: S(), now: NOW });
  assert.equal(r.ok, true);
  near(r.value, 10 * 48.5 * 1.05);
  assert.equal(r.commissionPct, 5);
  assert.equal(r.rateSource, "market");
});

test("estimate: 0% commission disables the fee", () => {
  const r = estimate(10, { from: "USD", to: "INR", table, settings: S({ commissionPct: 0 }), now: NOW });
  near(r.value, 485);
});

test("estimate: commission is not applied to balances, nor to same-currency", () => {
  near(estimate(10, { from: "USD", to: "INR", table, settings: S(), now: NOW, applyCommission: false }).value, 485);
  near(estimate(10, { from: "INR", to: "INR", table, settings: S(), now: NOW }).value, 10);
});

test("estimate: cross rates via USD", () => {
  const r = estimate(100, { from: "EUR", to: "CZK", table, settings: S({ commissionPct: 0 }), now: NOW });
  near(r.value, 100 * (21.2 / 0.86));
});

test("estimate: manual rate overrides only its own pair", () => {
  const s = S({ manualRate: { enabled: true, from: "USD", to: "INR", value: 52 } });
  const r = estimate(10, { from: "USD", to: "INR", table, settings: s, now: NOW });
  near(r.value, 10 * 52 * 1.05);
  assert.equal(r.rateSource, "manual");
  const other = estimate(10, { from: "EUR", to: "INR", table, settings: s, now: NOW });
  assert.equal(other.rateSource, "market");
});

test("estimate: manual rate works with no market data at all", () => {
  const s = S({ manualRate: { enabled: true, from: "USD", to: "INR", value: 50 } });
  const r = estimate(1, { from: "USD", to: "INR", table: null, settings: s, now: NOW });
  assert.equal(r.ok, true);
  near(r.value, 52.5);
});

test("estimate: never substitutes a rate of 1 when data is missing (upstream bug)", () => {
  assert.equal(estimate(10, { from: "USD", to: "INR", table: null, settings: S(), now: NOW }).ok, false);
  const noTarget = { ...table, rates: { USD: 1, EUR: 0.9 } };
  const r = estimate(10, { from: "USD", to: "INR", table: noTarget, settings: S(), now: NOW });
  assert.deepEqual([r.ok, r.reason], [false, "pair-unavailable"]);
});

test("estimate: stale rates still convert but are flagged; expired rates do not", () => {
  const stale = { ...table, providerUpdatedAt: NOW - 4 * 24 * 3600e3 };
  assert.equal(estimate(1, { from: "USD", to: "INR", table: stale, settings: S(), now: NOW }).freshness, "stale");
  const expired = { ...table, providerUpdatedAt: NOW - 40 * 24 * 3600e3 };
  assert.equal(estimate(1, { from: "USD", to: "INR", table: expired, settings: S(), now: NOW }).reason, "rates-expired");
});

test("explain: tooltip names the rate, source and commission", () => {
  const r = estimate(10, { from: "USD", to: "INR", table, settings: S(), now: NOW });
  const t = explain(r, (n, c) => formatMoney(n, c));
  assert.match(t, /USD 10\.00 × 48\.5000 \+ 5% bank commission/);
  assert.match(t, /Test Provider, 2026-10-23/);
  assert.match(t, /Estimate only/);
});

test("rates.buildTable: validates provider payloads", () => {
  const [erApi, currencyApi] = rates.PROVIDERS;
  const many = Object.fromEntries(Array.from({ length: 30 }, (_, i) => [`C${String.fromCharCode(65 + (i % 26))}${String.fromCharCode(65 + Math.floor(i / 26))}`, 1 + i]));
  const good = erApi.normalize && rates.buildTable(erApi, { result: "success", base_code: "USD", time_last_update_unix: NOW / 1000 - 3600, rates: { ...many, INR: 48.5, BAD: -1, NAN: "x" } }, NOW);
  assert.ok(good);
  assert.equal(good.rates.INR, 48.5);
  assert.equal(good.rates.BAD, undefined);
  assert.equal(good.rates.NAN, undefined);
  assert.equal(rates.buildTable(erApi, { result: "error" }, NOW), null);
  assert.equal(rates.buildTable(erApi, { result: "success", base_code: "EUR", rates: many }, NOW), null);
  assert.equal(rates.buildTable(erApi, { result: "success", base_code: "USD", rates: { INR: 48 } }, NOW), null, "too few currencies");
  const old = rates.buildTable(erApi, { result: "success", base_code: "USD", time_last_update_unix: NOW / 1000 - 60 * 86400, rates: many }, NOW);
  assert.equal(old, null, "provider data older than 30 days rejected");
  const lower = Object.fromEntries(Object.entries(many).map(([k, v]) => [k.toLowerCase(), v]));
  const ca = rates.buildTable(currencyApi, { date: "2026-10-23", usd: { ...lower, inr: 48.6, btc: 0.00001 } }, NOW);
  assert.equal(ca.rates.INR, 48.6);
  assert.equal(ca.rates.BTC, 0.00001, "3-letter codes kept");
});

test("rates.freshness / needsRefresh", () => {
  assert.equal(rates.freshness(null, NOW), "missing");
  assert.equal(rates.freshness(table, NOW), "fresh");
  assert.equal(rates.needsRefresh(table, NOW), false);
  assert.equal(rates.needsRefresh({ ...table, fetchedAt: NOW - 7 * 3600e3 }, NOW), true);
});

test("settings: global defaults for new users (no assumed commission)", () => {
  const d = settings.normalize(undefined);
  assert.equal(d.schema, 1);
  assert.equal(d.commissionPct, 0, "new users are not charged an assumed fee");
  assert.equal(d.steamdbRegion, "auto");
  assert.equal(d.rounding, "auto");
  assert.equal(d.thirdParty, false);
  assert.equal(d.display, "both");
  assert.deepEqual(d.sites, { steamStore: true, steamCommunity: true, steamdb: true, epic: true, ggdeals: true, gog: true });
  assert.equal(d.ggdealsSteamPrice, true);
  assert.equal(settings.normalize({ ggdealsSteamPrice: false }).ggdealsSteamPrice, false);
  assert.equal(d.setupDone, false);
});


test("settings: new user from detection", () => {
  const sa = settings.forNewUser({ country: "SA", currency: "SAR", confidence: "high" });
  assert.deepEqual([sa.targetCurrency, sa.targetCurrencySource, sa.setupDone, sa.commissionPct], ["SAR", "detected", false, 0]);
  const medium = settings.forNewUser({ country: "IN", currency: "INR", confidence: "medium" });
  assert.equal(medium.targetCurrency, "INR");
  const none = settings.forNewUser({ country: null, currency: null, confidence: "none" });
  assert.deepEqual([none.targetCurrency, none.targetCurrencySource], ["USD", "default"]);
});

test("settings: invalid values fall back; strings are coerced", () => {
  const s = settings.normalize({ commissionPct: "2,5", targetCurrency: "czk", display: "weird", manualRate: { enabled: true, value: "abc" } });
  assert.equal(s.commissionPct, 2.5);
  assert.equal(s.targetCurrency, "CZK");
  assert.equal(s.display, "both");
  assert.equal(s.manualRate.enabled, false, "manual rate without a valid value is disabled");
  assert.equal(settings.normalize({ commissionPct: -3 }).commissionPct, 0);
  assert.equal(settings.normalize({ commissionPct: 500 }).commissionPct, 100);
});

test("settings: migration from upstream keys keeps the user's choices", () => {
  const s = settings.fromUpstream({ converterActive: false, targetCurrency: "TWD", baseStoreCurrency: "RUB", taxValue: "3" });
  assert.equal(s.enabled, false);
  assert.equal(s.targetCurrency, "TWD");
  assert.equal(s.commissionPct, 3);
  assert.equal(s.sourceCurrency, "auto");
  assert.equal(settings.fromUpstream({ taxValue: "" }).commissionPct, 0);
  assert.equal(settings.fromUpstream({}), null, "no upstream data: not an upstream user");
  assert.equal(settings.fromUpstream({ taxValue: "3" }).setupDone, true);
});

test("regions: Turkey and Jordan are MENA USD, the U.S. is plain USD", () => {
  assert.equal(regions.regionForCountry("JO", "USD"), "USD-MENA");
  assert.equal(regions.regionForCountry("TR", "USD"), "USD-MENA");
  assert.equal(regions.regionForCountry("US", "USD"), "USD");
  assert.equal(regions.regionForCountry("AR", "USD"), "USD-LATAM");
  assert.equal(regions.regionForCountry("DE", "EUR"), "EUR");
});

test("findPrice: '$' never matches other dollar currencies", () => {
  const usd = { symbols: ["$", "USD"], decimal: ".", thousand: "," };
  const { findPrice } = require("../../src/core/money.js");
  assert.equal(findPrice("$13.49 at", usd).amount, 13.49);
  assert.equal(findPrice("all-time low: $0.65 at -90%", usd).amount, 0.65);
  assert.equal(findPrice("$1,299.99", usd).amount, 1299.99);
  assert.equal(findPrice("13.49 USD", usd).amount, 13.49);
  for (const other of ["R$ 59,97", "CDN$ 9.99", "$U479", "A$ 9.99", "S$9.99", "Mex$ 99.99", "NT$ 479", "HK$ 119.70", "COL$ 59700", "CLP$ 11999"]) {
    assert.equal(findPrice(other, usd), null, other);
  }
  assert.equal(findPrice("-33.36%", usd), null);
  assert.equal(findPrice("Dec 2020", usd), null);
});

test("findPrice: non-dollar regional formats", () => {
  const { findPrice } = require("../../src/core/money.js");
  assert.equal(findPrice("419₴", { symbols: ["₴", "UAH"], decimal: ",", thousand: " " }).amount, 419);
  assert.equal(findPrice("17,99€", { symbols: ["€", "EUR"], decimal: ",", thousand: "." }).amount, 17.99);
  assert.equal(findPrice("Rp 209999", { symbols: ["Rp", "IDR"], decimal: ",", thousand: "." }).amount, 209999);
  assert.equal(findPrice("5.99 KD", { symbols: ["KD", "KWD"], decimal: ".", thousand: ",", places: 3 }).amount, 5.99);
});

test("regions: every region has a SteamDB code; MENA is 'tr'", () => {
  assert.equal(regions.REGIONS.length, 41);
  assert.ok(regions.REGIONS.every((r) => r.steamdb));
  assert.equal(new Set(regions.REGIONS.map((r) => r.steamdb)).size, 41);
  assert.equal(regions.regionForSteamdbCc("tr").id, "USD-MENA");
  assert.equal(regions.regionForSteamdbCc("TR").id, "USD-MENA");
  assert.equal(regions.regionForSteamdbCc("us").id, "USD");
  assert.equal(regions.regionForSteamdbCc("xx"), null);
});

test("rates.withCustomCurrencies: custom units derive from their base", () => {
  const t = rates.withCustomCurrencies(table, { BMC: { baseCurrency: "USD", rate: 5 }, KSH: { baseCurrency: "INR", rate: 50 }, BAD: { baseCurrency: "XXX", rate: 1 } });
  near(t.rates.BMC, 0.2);
  near(t.rates.KSH, 48.5 / 50);
  assert.equal(t.rates.BAD, undefined);
  assert.equal(table.rates.BMC, undefined, "cached table not modified");
});

test("priceRegexSource: compiles and matches for every currency symbol in the data", () => {
  const fs = require("node:fs");
  const vm = require("node:vm");
  const path = require("node:path");
  const { priceRegexSource } = require("../../src/core/money.js");
  const ctx = {};
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(path.join(__dirname, "../../src/data/currencies.js"), "utf8") + ";globalThis.all=allCurrencies", ctx);
  for (const [code, s] of Object.entries(ctx.all)) {
    const symbols = [...new Set([].concat(s, code))];
    const re = new RegExp(priceRegexSource(symbols, code), "u");
    const sym = symbols[0];
    assert.ok(re.test(`${sym} 12.50`) || re.test(`12.50${sym}`), `${code} (${sym})`);
  }
});

test("displayAmount: rounds estimates UP to whole units", () => {
  const { displayAmount } = require("../../src/core/convert.js");
  assert.deepEqual(displayAmount(132.21, true), { value: 133, places: 0 });
  assert.deepEqual(displayAmount(132.01, true), { value: 133, places: 0 });
  assert.deepEqual(displayAmount(525, true), { value: 525, places: 0 }, "exact whole amounts stay");
  assert.deepEqual(displayAmount(10 * 50 * 1.05, true), { value: 525, places: 0 }, "float noise (525.0000000001) does not add 1");
  assert.deepEqual(displayAmount(0.1 + 0.2 + 131.7, true), { value: 132, places: 0 });
  assert.deepEqual(displayAmount(-262.5, true), { value: -263, places: 0 }, "negative amounts round away from zero");
  assert.deepEqual(displayAmount(0.351, true), { value: 0.36, places: 2 }, "below 1: cents, rounded up");
  assert.deepEqual(displayAmount(132.21, false), { value: 132.21, places: null }, "off: unchanged");
});

test("formatMoney: places override for whole-number estimates", () => {
  assert.equal(formatMoney(133, "INR", null, { places: 0 }), "INR 133");
  assert.equal(formatMoney(52500, "INR", null, { places: 0 }), "INR 52,500");
  assert.equal(formatMoney(10, "EUR", { places: 2, symbolFormat: "€", thousand: ".", decimal: ",", right: true }, { places: 0 }), "10€");
  assert.equal(formatMoney(0.36, "INR", null, { places: 2 }), "INR 0.36");
});

test("explain: tooltip shows the exact value and the rounded one", () => {
  const r = estimate(1.26, { from: "USD", to: "INR", table, settings: S(), now: NOW });
  const t = explain(r, (n, c) => formatMoney(n, c), "INR 65");
  assert.match(t, /^≈ INR 64\.17 = /);
  assert.match(t, /Shown rounded up: INR 65/);
  assert.doesNotMatch(explain(r, (n, c) => formatMoney(n, c), "INR 64.17"), /rounded/);
});

test("rounding modes: auto uses whole units only for low-value currencies", () => {
  const { displayAmount, prefersWholeUnits } = require("../../src/core/convert.js");
  assert.equal(prefersWholeUnits("INR", table), true, "1 INR ≈ $0.02");
  assert.equal(prefersWholeUnits("EUR", table), false);
  assert.equal(prefersWholeUnits("CZK", table), true, "1 CZK ≈ $0.047");
  assert.equal(prefersWholeUnits("XYZ", table), false, "unknown rate: exact");
  assert.deepEqual(displayAmount(132.21, "auto", true), { value: 133, places: 0 });
  assert.deepEqual(displayAmount(9.45, "auto", false), { value: 9.45, places: null }, "€9.45 is not shown as €10");
  assert.deepEqual(displayAmount(9.45, "whole", false), { value: 10, places: 0 });
  assert.deepEqual(displayAmount(132.21, "exact", true), { value: 132.21, places: null });
  assert.equal(settings.normalize({ rounding: "whole" }).rounding, "whole");
  assert.equal(settings.normalize({ rounding: "bogus" }).rounding, "auto");
});

