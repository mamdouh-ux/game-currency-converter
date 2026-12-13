/**
 * GOG.com price conversion.
 *
 * GOG shows every price on a page in the visitor's store currency (picked in the page
 * footer; some countries can choose between their own currency and others). That
 * currency is read from the page itself, never assumed: from GOG's "prices in …" page
 * classes and the footer's currency picker, which must agree. Several currencies share
 * a sign on GOG ("$" is used for USD, AUD, CAD, MXN, NZD and SGD alike), so the sign
 * alone never decides the currency.
 *
 * GOG has two kinds of price markup:
 *  - newer pages (home, catalog, sales): `price-value` elements whose text includes the
 *    sign ("$7.99", "7,25 €", "TL 367,09");
 *  - older pages (product pages, editions, DLC tiles, cart total): bare numbers in
 *    `._price` elements, with the sign added by GOG's stylesheet. The sign is read from
 *    the stylesheet, and while an estimate is shown the element's text carries the full
 *    price instead (the stylesheet's sign is hidden), so the layout stays one element.
 *
 * Every price must be written with the page currency's sign, or it is left alone.
 * "Lowest price in the last 30 days" is a past price and is marked as such.
 */
(function (root) {
  const SEGC = root.SEGC;
  const page = SEGC.page;
  const { money } = SEGC;

  const ORIG = "segcOrig";
  const SHOWN = "segcShown";
  const TITLE = "segcTitle";
  const PRE = "segcPre";
  const POST = "segcPost";
  const PLAIN = "segc-gog-plain"; // hides GOG's stylesheet sign while our text includes it

  const MODERN = "price-value .base-value, price-value .final-value";
  const LEGACY = "._price:not(.menu-v3__dropdown-item-count)";
  const PRICE_SELECTOR = `${MODERN}, ${LEGACY}`;
  const TIGHT =
    ".product-tile__price-info, .product-tile__prices-inner, .product-tile__prices, .edition-picker-list__price, .product-actions-price, price-value.is-large";
  const BEFORE_DISCOUNT = ".base-value, .product-actions-price__base-amount";
  const PAST = ".product-actions__lowest-price-value";
  const BUY_BOX = ".product-actions-price"; // big price on product pages
  const BUY_FINAL = ".product-actions-price__final-amount";
  const NBSP = String.fromCharCode(160);
  const LIST_ROW = ".product-tile--list"; // DLC rows: fixed height, one line per price
  const LIST_BASE = ".product-tile__price"; // the struck-through price in a DLC row

  // How GOG writes each of its store currencies, beyond the ISO code and Intl's signs.
  const GOG_SIGNS = {
    USD: ["$"], AUD: ["$"], CAD: ["$"], MXN: ["$"], NZD: ["$"], SGD: ["$"],
    EUR: ["€"], GBP: ["£"], PLN: ["zł"], BRL: ["R$"], CHF: ["CHF"], CNY: ["¥"], JPY: ["￥", "¥"],
    KRW: ["₩"], DKK: ["kr.", "kr"], NOK: ["kr"], SEK: ["kr"], RUB: ["₽"], TRY: ["TL", "₺"],
    UAH: ["₴"], CZK: ["Kč"], HUF: ["Ft"], IDR: ["Rp"], ILS: ["₪"], KZT: ["₸"], RON: ["lei"],
    SAR: ["SAR"], AED: ["د.إ.", "د.إ"], THB: ["฿"], ZAR: ["R"],
  };
  const BIDI = /[‎‏‪-‮⁦-⁩]/g;

  let ctx = null; // { code, symbols }
  let priceRe = null;

  /* ---------- the page's currency ---------- */

  /** The page's store currency, or null when it is missing or the signals disagree. */
  function pageCurrency() {
    const found = new Set();
    for (const el of [document.querySelector("nav.menu-v3"), document.body]) {
      for (const c of el?.classList || []) {
        const m = c.match(/^(?:_|menu-)prices-in-([a-z]{3})$/);
        if (m) found.add(m[1].toUpperCase());
      }
    }
    const select = document.getElementById("footer-v3-currency-select");
    if (select) {
      const option = select.classList.contains("ng-not-empty") ? select.selectedOptions[0] : select.querySelector("option[selected]");
      if (option && /^[A-Z]{3}$/.test(option.value)) found.add(option.value);
    }
    return found.size === 1 ? [...found][0] : null;
  }

  function symbolsFor(code) {
    const symbols = new Set([code, ...(GOG_SIGNS[code] || [])]);
    for (const display of ["symbol", "narrowSymbol"]) {
      try {
        const part = new Intl.NumberFormat("en-US", { style: "currency", currency: code, currencyDisplay: display })
          .formatToParts(1)
          .find((p) => p.type === "currency");
        if (part) symbols.add(part.value);
      } catch (_) {}
    }
    // eslint-disable-next-line no-undef -- global from src/data/currencies.js
    const known = typeof allCurrencies !== "undefined" ? allCurrencies[code] : undefined;
    for (const s of [].concat(known || [])) symbols.add(s);
    return [...symbols].sort((a, b) => b.length - a.length);
  }

  /** Re-reads the page currency; returns true when it changed. */
  function resolveContext() {
    const code = pageCurrency();
    if ((ctx?.code || null) === code) return false;
    if (!code) {
      ctx = null;
      priceRe = null;
      page.log("GOG: page currency unknown, not converting");
      return true;
    }
    ctx = { code, symbols: symbolsFor(code) };
    const src = money.priceRegexSource(ctx.symbols.filter((s) => s !== code), code);
    priceRe = new RegExp(`^\\s*-?\\s*(?:${src})\\s*$`, "u");
    page.log(`GOG: prices in ${code}`);
    return true;
  }

  function enabled() {
    const s = page.state.settings;
    return s.enabled && s.sites.gog;
  }

  /* ---------- reading a price ---------- */

  function valueNode(el) {
    let last = null;
    for (let n = el.firstChild; n; n = n.nextSibling) {
      if (n.nodeType === Node.TEXT_NODE && n.textContent.trim()) last = n;
    }
    return last;
  }

  /** Text of a CSS `content` value ("\"$ \"" -> "$ "), or "" when it shows nothing. */
  function pseudoText(el, which) {
    const style = getComputedStyle(el, which);
    if (style.display === "none") return "";
    const m = style.content.match(/^"((?:[^"\\]|\\.)*)"$/);
    return m ? m[1].replace(/\\(.)/g, "$1") : "";
  }

  /** The sign GOG's stylesheet draws around an older-style price, remembered per element. */
  function stylesheetSign(el) {
    if (!el.classList.contains(PLAIN)) {
      el.dataset[PRE] = pseudoText(el, "::before");
      el.dataset[POST] = pseudoText(el, "::after");
    }
    return [el.dataset[PRE] || "", el.dataset[POST] || ""];
  }

  const isLegacy = (el) => el.matches(LEGACY);

  function processItem(el) {
    const node = valueNode(el);
    if (!node) return;
    const current = node.textContent;
    if (el.dataset[SHOWN] === undefined || current !== el.dataset[SHOWN]) el.dataset[ORIG] = current;
    const original = el.dataset[ORIG];
    const legacy = isLegacy(el);

    let next = original;
    let plain = false;
    let title = null;
    let badge = null; // buy box: estimate as a small label under GOG's big price
    // Older pages: a bare number; the sign comes from the stylesheet.
    const bare = /^\s*-?\d[\d.,\u00a0\u202f ]*\s*$/.test(original);
    if (enabled() && ctx && (!legacy || bare)) {
      const [pre, post] = legacy ? stylesheetSign(el) : ["", ""];
      const shown = (legacy ? `${pre}${original.trim()}${post}` : original).replace(BIDI, "").trim();
      if (priceRe.test(shown)) {
        const found = money.findPrice(shown, { symbols: ctx.symbols });
        const amount = found && (/^-/.test(shown) ? -Math.abs(found.amount) : found.amount);
        if (found && amount !== 0) {
          const historical = el.matches(PAST);
          const r = page.convertAmount(amount, { from: ctx.code, historical });
          if (r?.ok) {
            const text = r.text + (historical ? "*" : "");
            const both = page.state.settings.display === "both";
            const sep = el.closest(TIGHT) ? "\n≈ " : ` ≈${NBSP}`;
            if (both && el.closest(BUY_BOX)) {
              // The buy box is sized for one large number: GOG's price stays, the estimate goes under it.
              if (el.matches(BUY_FINAL)) badge = `≈ ${text}`;
            } else if (both && el.closest(LIST_ROW)) {
              // Too narrow for two estimates and too short for two lines: the price paid gets
              // the estimate on the same line, the struck-through price only in its tooltip.
              if (!el.matches(LIST_BASE)) {
                next = `${shown} ≈${NBSP}${text}`;
                plain = legacy;
              }
            } else {
              next = both ? `${shown}${sep}${text}` : text;
              plain = legacy;
            }
            title =
              `${r.title}${el.matches(BEFORE_DISCOUNT) ? "\nPrice before discount." : ""}` +
              `${historical ? "\nLowest price in the last 30 days before the discount." : ""}` +
              `\n\nGOG price: ${shown} (${ctx.code})`;
          }
        }
      }
    }
    if (node.textContent !== next) node.textContent = next;
    el.classList.toggle(PLAIN, plain);
    el.classList.toggle("segc-two-line", next.includes("\n"));
    el.dataset[SHOWN] = next;
    setTitle(el, title);
    if (el.matches(BUY_FINAL)) setBuyBadge(el, badge, title);
  }

  /** Small estimate label under the buy box's price (or removed when not needed). */
  function setBuyBadge(el, text, title) {
    const box = el.closest(BUY_BOX);
    if (!box) return;
    let b = box.parentElement.querySelector(":scope > .segc-gog-buy");
    if (!text) {
      b?.remove();
      return;
    }
    if (!b) {
      b = document.createElement("span");
      b.className = "segc-est segc-gog-buy";
      box.after(b);
    }
    if (b.textContent !== text) b.textContent = text;
    if (b.title !== (title || "")) b.title = title || "";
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
    const root = scope.nodeType === Node.ELEMENT_NODE || scope.nodeType === Node.DOCUMENT_NODE ? scope : null;
    if (!root) return;
    if (root.nodeType === Node.ELEMENT_NODE && root.matches(PRICE_SELECTOR)) processItem(root);
    root.querySelectorAll(PRICE_SELECTOR).forEach(processItem);
  }

  /* ---------- dynamic content (catalog filters, carousels, cart) ---------- */

  let timer = null;
  let queued = new Set();

  function flush() {
    timer = null;
    const items = queued;
    queued = new Set();
    if (resolveContext()) {
      reprocess();
      return;
    }
    items.forEach((n) => (n === document || n.isConnected) && processAll(n));
  }

  function queue(n) {
    queued.add(n);
    if (!timer) timer = setTimeout(flush, 120);
  }

  const isOwn = (n) => (n.nodeType === Node.ELEMENT_NODE ? n : n.parentElement)?.closest?.(".segc-gog-buy");

  function onMutations(mutations) {
    for (const m of mutations) {
      if (m.type !== "attributes" && isOwn(m.target)) continue;
      if (m.type === "attributes") {
        queue(document);
        continue;
      }
      if (m.type === "characterData") {
        const el = m.target.parentElement;
        if (el && m.target.textContent !== el.dataset[SHOWN]) queue(el);
        continue;
      }
      for (const n of m.addedNodes) {
        if (isOwn(n)) continue;
        if (n.nodeType === Node.ELEMENT_NODE) queue(n);
        else if (n.nodeType === Node.TEXT_NODE && n.parentElement && n.textContent !== n.parentElement.dataset[SHOWN]) queue(n.parentElement);
      }
    }
  }

  function reprocess() {
    document.querySelectorAll("[data-segc-shown]").forEach(processItem);
    processAll();
  }

  function watchCurrency(observer) {
    const targets = [document.body, document.querySelector("nav.menu-v3"), document.getElementById("footer-v3-currency-select")];
    for (const t of targets) if (t) observer.observe(t, { attributes: true, attributeFilter: ["class"] });
  }

  async function start() {
    await page.load();
    resolveContext();
    processAll();
    const observer = new MutationObserver(onMutations);
    observer.observe(document.body, { childList: true, subtree: true, characterData: true });
    watchCurrency(new MutationObserver(onMutations));
    page.onChange(() => {
      resolveContext();
      reprocess();
    });
  }

  SEGC.gog = { processAll, resolveContext, pageCurrency, symbolsFor, GOG_SIGNS };
  start().catch((error) => console.error("[Game Currency Converter]", error));
})(globalThis);
