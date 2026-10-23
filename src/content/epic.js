/**
 * Epic Games Store price conversion.
 *
 * Epic shows each visitor prices in ONE currency (one of ~43 local currencies, else USD).
 * Regional USD prices differ by country, so the currency is read from the page itself,
 * never assumed from the user's country:
 *   1. structured data in the page ("currencyCode" / "priceCurrency" in inline JSON),
 *   2. else the currency remembered from an earlier Epic page in this browser, but only if
 *      the prices on this page are written with that currency's symbol.
 * If the currency cannot be determined, nothing is converted.
 *
 * Only elements whose entire text is a single price in that currency are converted
 * ("$19.99", "19,99 €"). Percentages, "Free", ratings, counts and IDs are never touched.
 * Checkout/purchase pages are excluded in the manifest; reward amounts get no commission.
 */
(function (root) {
  const SEGC = root.SEGC;
  const page = SEGC.page;
  const { money } = SEGC;

  const ORIG = "segcOrig";
  const SHOWN = "segcShown";
  const TITLE = "segcTitle";
  const SKIP = "script, style, textarea, input, select, option, [contenteditable], .segc-tp, .segc-est";
  // Amounts in these contexts are not card charges (rewards earned, wallet balance).
  const NO_COMMISSION = /reward|balance|wallet|credit/i;

  let currency = null; // { code, symbols, decimal, thousand, via }
  let exactRe = null;

  /* ---------- the page's currency ---------- */

  function siteLocale() {
    const fromPath = location.pathname.split("/")[1];
    const tag = /^[a-z]{2}(-[A-Z]{2}|-[A-Za-z]{4})?$/.test(fromPath || "") ? fromPath : document.documentElement.lang || "en-US";
    try {
      return new Intl.Locale(tag).toString();
    } catch (_) {
      return "en-US";
    }
  }

  /** Most frequent currency code in the page's inline JSON. */
  function currencyFromPageData() {
    const counts = {};
    const re = /"(?:currencyCode|priceCurrency)"\s*:\s*"([A-Z]{3})"/g;
    for (const s of document.querySelectorAll('script:not([src]), script[type="application/ld+json"]')) {
      const text = s.textContent;
      if (!text || text.length > 3e6) continue;
      for (const m of text.matchAll(re)) counts[m[1]] = (counts[m[1]] || 0) + 1;
    }
    const best = Object.entries(counts).sort((a, b) => b[1] - a[1])[0];
    return best ? best[0] : null;
  }

  /** How this site locale writes `code`: symbols and separators (e.g. en-US USD -> "$", "."). */
  function describe(code, locale) {
    const symbols = new Set([code]);
    let decimal = ".";
    let thousand = ",";
    for (const display of ["symbol", "narrowSymbol"]) {
      try {
        const parts = new Intl.NumberFormat(locale, { style: "currency", currency: code, currencyDisplay: display }).formatToParts(12345.6);
        for (const p of parts) {
          if (p.type === "currency") symbols.add(p.value);
          if (p.type === "decimal") decimal = p.value;
          if (p.type === "group") thousand = p.value;
        }
      } catch (_) {}
    }
    // Also the forms used elsewhere on the web ("US$", "CA$" …) and Steam's tables.
    for (const s of [].concat(allCurrencies?.[code] || [])) symbols.add(s);
    if (code === "USD") symbols.add("US$");
    return { code, symbols: [...symbols], decimal, thousand };
  }

  // Currencies Epic sells in (help article "Which currencies do you accept…"); other
  // countries see USD (Iceland: EUR).
  const EPIC_CURRENCIES = [
    "USD", "CAD", "AUD", "GBP", "EUR", "PLN", "RUB", "KRW", "JPY", "TRY", "UAH", "BRL", "SEK", "DKK", "NOK",
    "MXN", "PEN", "CZK", "ILS", "CHF", "HUF", "RON", "CLP", "COP", "NZD", "INR", "SAR", "AED", "ZAR", "CRC",
    "UYU", "HKD", "IDR", "MYR", "PHP", "SGD", "THB", "VND", "KZT", "QAR", "BGN", "TWD", "CNY",
  ];

  /** The sign `locale` uses for `code` in standard formatting ("$" for USD in en-US, "CA$" for CAD). */
  function standardSymbol(code, locale) {
    try {
      return new Intl.NumberFormat(locale, { style: "currency", currency: code }).formatToParts(1).find((p) => p.type === "currency")?.value || null;
    } catch (_) {
      return null;
    }
  }

  // A price as Epic writes it: optional minus, a short sign before or after the number.
  const PRICE_SHAPE = /^\s*-?\s*(?:([^\d\s.,-][^\d\s]{0,3})\s?\d[\d.,\u00a0\u202f ]*|\d[\d.,\u00a0\u202f ]*\s?([^\d\s.,%-][^\d\s%]{0,3}))\s*$/u;

  /** The currency signs used by price-like elements currently on the page. */
  function shownSymbols(limit = 300) {
    const symbols = new Set();
    const walker = document.createTreeWalker(document.body || document.documentElement, NodeFilter.SHOW_TEXT);
    let seen = 0;
    while (walker.nextNode() && seen < limit) {
      const el = walker.currentNode.parentElement;
      if (!el || el.childElementCount || el.closest(SKIP)) continue;
      const text = el.dataset[ORIG] ?? walker.currentNode.textContent;
      const m = text.match(PRICE_SHAPE);
      if (!m) continue;
      seen++;
      symbols.add((m[1] || m[2]).trim());
    }
    return symbols;
  }

  /**
   * The single Epic currency whose standard sign (in this page's language) matches every
   * sign shown, or null when none or more than one currency fits.
   */
  function inferCurrency(symbols, locale) {
    if (!symbols.size) return null;
    let candidates = null;
    for (const sym of symbols) {
      const codes = EPIC_CURRENCIES.filter((c) => c === sym || standardSymbol(c, locale) === sym);
      if (!codes.length) continue; // not a currency sign at all ("PEGI 18", "7+")
      candidates = candidates ? candidates.filter((c) => codes.includes(c)) : codes;
    }
    return candidates && candidates.length === 1 ? candidates[0] : null;
  }

  async function resolveCurrency() {
    const locale = siteLocale();
    const shown = shownSymbols();
    const fromData = currencyFromPageData();
    const inferred = inferCurrency(shown, locale);
    let code = null;
    let via = null;
    // Page data is trusted only when the prices on screen are written in that currency.
    if (fromData && (shown.size === 0 || shown.has(fromData) || shown.has(standardSymbol(fromData, locale)))) {
      code = fromData;
      via = "page data";
    } else if (inferred) {
      code = inferred;
      via = `price format (${[...shown].join(" ")} in ${locale})`;
    }
    currency = code ? { ...describe(code, locale), via } : null;
    if (code) chrome.storage.local.set({ epicCurrency: { code, via, at: Date.now() } });
    exactRe = currency
      ? new RegExp(`^\\s*-?\\s*(?:${money.priceRegexSource(currency.symbols.filter((s) => s !== currency.code), currency.code)})\\s*$`, "u")
      : null;
    page.log(`Epic currency: ${currency ? `${currency.code} (${via})` : `unknown (signs: ${[...shown].join(" ") || "none"}), not converting`}`);
  }

  /* ---------- finding and converting prices ---------- */

  function enabled() {
    const s = page.state.settings;
    return s.enabled && s.sites.epic;
  }

  function priceElements(scope) {
    if (!exactRe) return [];
    const out = [];
    const rootNode = scope.nodeType === Node.ELEMENT_NODE || scope.nodeType === Node.DOCUMENT_NODE ? scope : null;
    if (!rootNode) return out;
    if (rootNode.nodeType === Node.ELEMENT_NODE && rootNode.dataset[SHOWN] !== undefined) out.push(rootNode);
    const walker = document.createTreeWalker(rootNode, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
      const el = walker.currentNode.parentElement;
      if (!el || el.childElementCount) continue;
      if (el.dataset[SHOWN] !== undefined) {
        out.push(el); // already handled: re-check (text may have been re-rendered)
        continue;
      }
      if (exactRe.test(walker.currentNode.textContent) && !el.closest(SKIP)) out.push(el);
    }
    return out;
  }

  /**
   * True for amounts that are not card charges, e.g. "Earn 5% back in Epic Rewards: $1.00".
   * Only the amount's own small block counts: the nearest ancestor (up to 3 levels) that
   * mentions rewards/balance must contain no other price, so the main price in a purchase
   * box that also advertises rewards still gets the commission.
   */
  function noCommission(el) {
    // Decided once per element, from the original page, and remembered: after conversion
    // the neighbouring prices no longer look like source-currency prices.
    if (el.dataset.segcNoFee !== undefined) return el.dataset.segcNoFee === "1";
    const priceRe = new RegExp(money.priceRegexSource(currency.symbols.filter((s) => s !== currency.code), currency.code), "gu");
    let result = false;
    let n = el.parentElement;
    for (let i = 0; i < 3 && n; i++, n = n.parentElement) {
      const text = n.textContent || "";
      const prices = Math.max((text.match(priceRe) || []).length, n.querySelectorAll("[data-segc-shown]").length);
      if (prices > 1) break; // reached a block with several prices
      if (NO_COMMISSION.test(n.getAttribute("aria-label") || "") || (text.length < 200 && NO_COMMISSION.test(text))) {
        result = true;
        break;
      }
    }
    el.dataset.segcNoFee = result ? "1" : "0";
    return result;
  }

  function isOriginalPrice(el) {
    // Crossed-out "was" prices: <s>, <del> or line-through styling.
    if (el.closest("s, del, strike")) return true;
    const deco = getComputedStyle(el).textDecorationLine || "";
    return deco.includes("line-through");
  }

  function processItem(el) {
    const node = el.firstChild;
    if (!node || node.nodeType !== Node.TEXT_NODE) return;
    const current = node.textContent;
    if (el.dataset[SHOWN] === undefined || current !== el.dataset[SHOWN]) el.dataset[ORIG] = current;
    const original = el.dataset[ORIG];

    let next = original;
    let title = null;
    if (enabled() && currency && exactRe.test(original)) {
      const found = money.findPrice(original, { symbols: currency.symbols, decimal: currency.decimal, thousand: currency.thousand });
      // "-$66.40" (cart "Sale Discount"): the minus sits before the sign.
      const amount = found && (/^\s*[-−]/.test(original) ? -Math.abs(found.amount) : found.amount);
      // $0.00 (e.g. an empty Epic Rewards balance) needs no estimate.
      const r = found && amount !== 0 && page.convertAmount(amount, { from: currency.code, applyCommission: !noCommission(el) });
      if (r?.ok) {
        next = page.state.settings.display === "both" ? `${original.trim()} ≈ ${r.text}` : r.text;
        title = `${r.title}${isOriginalPrice(el) ? "\nPrice before discount." : ""}\n\nEpic Games Store price: ${original.trim()} (${currency.code})`;
      }
    }
    if (node.textContent !== next) node.textContent = next;
    el.dataset[SHOWN] = next;
    setTitle(el, title);
  }

  function setTitle(el, title) {
    if (title) {
      if (el.dataset[TITLE] === undefined) el.dataset[TITLE] = el.getAttribute("title") || "";
      if (el.getAttribute("title") !== title) el.setAttribute("title", title);
    } else if (el.dataset[TITLE] !== undefined) {
      if (el.dataset[TITLE]) el.setAttribute("title", el.dataset[TITLE]);
      else el.removeAttribute("title");
      delete el.dataset[TITLE];
    }
  }

  function processAll(scope = document) {
    priceElements(scope).forEach(processItem);
  }

  /* ---------- dynamic pages (Epic is a single-page app) ---------- */

  let queued = new Set();
  let timer = null;
  let lastPath = location.pathname;

  function flush() {
    timer = null;
    const items = queued;
    queued = new Set();
    items.forEach((n) => (n.isConnected || n === document) && processAll(n));
  }

  function queue(n) {
    queued.add(n);
    if (!timer) timer = setTimeout(flush, 120);
  }

  let retryTimer = null;

  function onMutations(mutations) {
    if (location.pathname !== lastPath) {
      // Client-side navigation: the new page may carry fresh currency data.
      lastPath = location.pathname;
      resolveCurrency().then(() => queue(document));
    } else if (!currency && !retryTimer) {
      // Prices often arrive after the page: try to identify the currency again (throttled).
      retryTimer = setTimeout(() => {
        retryTimer = null;
        resolveCurrency().then(() => currency && queue(document));
      }, 400);
    }
    for (const m of mutations) {
      if (m.type === "characterData") {
        const el = m.target.parentElement;
        if (el && m.target.textContent !== el.dataset[SHOWN]) queue(el);
        continue;
      }
      for (const n of m.addedNodes) {
        if (n.nodeType === Node.ELEMENT_NODE) queue(n);
        else if (n.nodeType === Node.TEXT_NODE && n.parentElement && n.textContent !== n.parentElement.dataset[SHOWN]) queue(n.parentElement);
      }
    }
  }

  async function start() {
    await page.load();
    await resolveCurrency();
    processAll();
    new MutationObserver(onMutations).observe(document, { childList: true, subtree: true, characterData: true });
    page.onChange(() => {
      exactRe && document.querySelectorAll("[data-segc-shown]").forEach(processItem);
      processAll();
    });
  }

  SEGC.epic = { processAll, resolveCurrency, currencyFromPageData, describe, get currency() { return currency; } };
  start().catch((error) => console.error("[Game Currency Converter]", error));
})(globalThis);
