/**
 * GG.deals price conversion.
 *
 * GG.deals shows every price on a page in the currency of the visitor's selected region
 * (United States → USD, Brazil → BRL, the euro countries and "Europe" → EUR, …). The
 * currency is read from the region selector, and the prices on the page must be written
 * with that currency's sign, or nothing is converted.
 *
 * Converted: current prices (`.price`), prices before a discount (`.base-price`), bundle
 * tiers and pop-ups (`.price-inner`), including GG.deals' own "~" estimates (price after
 * voucher and shop fee). Past lows are marked as converted at today's rate. Fee labels,
 * descriptive text, filters and tooltips are left alone.
 *
 * GG.deals has no regional pricing for every Steam region (e.g. MENA or LATAM U.S.
 * dollars), so its Steam offer can differ from what Steam charges the user. On pages that
 * link to a Steam app, the user's own Steam price is fetched (app ID + country only) and
 * shown under GG.deals' Steam offer when it differs.
 */
(function (root) {
  const SEGC = root.SEGC;
  const page = SEGC.page;
  const { money, regions } = SEGC;

  const ORIG = "segcOrig";
  const SHOWN = "segcShown";
  const TITLE = "segcTitle";
  const PRICE_SELECTOR = ".price, .base-price, .price-inner";
  const TIGHT = '.layout-game-header, .game-lowest-price-row, .game-lowest-price-current, [id^="bundle-table"]';

  // GG.deals region code (from its region selector) -> currency.
  const REGION_CURRENCY = {
    us: "USD", gb: "GBP", au: "AUD", br: "BRL", ca: "CAD", ch: "CHF", no: "NOK", se: "SEK", dk: "DKK", pl: "PLN",
    eu: "EUR", be: "EUR", fi: "EUR", fr: "EUR", de: "EUR", ie: "EUR", it: "EUR", nl: "EUR", es: "EUR",
  };

  let ctx = null; // { region, code, symbols }
  let priceRe = null;

  /* ---------- the page's region and currency ---------- */

  function selectedRegion() {
    // The region picker's current value; never one of the choices in its drop-down list.
    const el =
      document.querySelector(".settings-menu-select-action-value .flag-regular-icon") ||
      document.querySelector('[data-mobile-screen-target="region-currency"] .flag-regular-icon') ||
      [...document.querySelectorAll(".flag-regular-icon")].find((f) => !f.closest(".list-regions, .settings-menu-select-option"));
    const m = el && [...el.classList].map((c) => c.match(/^flag-regular-icon-([a-z]{2,3})$/)).find(Boolean);
    return m ? m[1] : null;
  }

  function symbolsFor(code) {
    const symbols = new Set([code]);
    for (const display of ["symbol", "narrowSymbol"]) {
      try {
        const part = new Intl.NumberFormat("en-US", { style: "currency", currency: code, currencyDisplay: display }).formatToParts(1).find((p) => p.type === "currency");
        if (part) symbols.add(part.value);
      } catch (_) {}
    }
    for (const s of [].concat(allCurrencies?.[code] || [])) symbols.add(s);
    return [...symbols];
  }

  function resolveContext() {
    const region = selectedRegion();
    const code = region && REGION_CURRENCY[region];
    if (!code) {
      ctx = null;
      priceRe = null;
      page.log(`GG.deals region ${region || "unknown"}: currency unknown, not converting`);
      return;
    }
    ctx = { region, code, symbols: symbolsFor(code) };
    const src = money.priceRegexSource(ctx.symbols.filter((s) => s !== code), code);
    priceRe = new RegExp(`^\\s*~?\\s*-?\\s*(?:${src})\\s*$`, "u");
    page.log(`GG.deals region ${region}: prices in ${code}`);
  }

  function enabled() {
    const s = page.state.settings;
    return s.enabled && s.sites.ggdeals;
  }

  /* ---------- finding prices ---------- */

  /** The text node holding the visible amount (after any screen-reader label). */
  function valueNode(el) {
    let last = null;
    for (let n = el.firstChild; n; n = n.nextSibling) {
      if (n.nodeType === Node.TEXT_NODE && n.textContent.trim()) last = n;
    }
    return last;
  }

  function isHistorical(el) {
    if (el.closest("#game-header-historical-low-prices")) return true;
    const row = el.closest(".game-lowest-price-row");
    // "12 months low … currently active" is still a current offer.
    return !!row && !row.querySelector(".game-lowest-price-col.active");
  }

  /** On USD pages, offer rows carry their price as a plain number: it must agree. */
  function agreesWithRow(el, amount) {
    if (ctx.code !== "USD" || !el.matches(".price")) return true;
    const row = el.closest("[data-deal-value]");
    if (!row || row.querySelector(".price") !== el) return true;
    const v = Number(row.getAttribute("data-deal-value"));
    return !Number.isFinite(v) || Math.abs(v - amount) < 0.006;
  }

  function processItem(el) {
    const node = valueNode(el);
    if (!node) return;
    const current = node.textContent;
    if (el.dataset[SHOWN] === undefined || current !== el.dataset[SHOWN]) el.dataset[ORIG] = current;
    const original = el.dataset[ORIG];

    let next = original;
    let title = null;
    let badge = null; // game header: estimate shown as a small label under the big price
    if (enabled() && ctx && priceRe.test(original)) {
      const found = money.findPrice(original, { symbols: ctx.symbols });
      const amount = found && (/^\s*~?\s*[-−]/.test(original) ? -Math.abs(found.amount) : found.amount);
      if (found && amount !== 0 && agreesWithRow(el, Math.abs(amount))) {
        const historical = isHistorical(el);
        const r = page.convertAmount(amount, { from: ctx.code, historical });
        if (r?.ok) {
          const text = r.text + (historical ? "*" : "");
          const both = page.state.settings.display === "both";
          if (both && el.closest(".layout-game-header")) {
            // The header boxes have a fixed height for one large number.
            badge = `≈ ${text}`;
          } else {
            // Narrow boxes (lowest-price rows, bundle tiers): estimate on its own line.
            const sep = el.closest(TIGHT) ? "\n≈ " : " ≈ ";
            next = both ? `${original.trim()}${sep}${text}` : `${/^\s*~/.test(original) ? "~" : ""}${text}`;
          }
          title = `${r.title}${el.matches(".base-price") ? "\nPrice before discount." : ""}${/^\s*~/.test(original) ? "\nGG.deals estimate (after voucher and shop fee)." : ""}\n\nGG.deals price: ${original.trim()} (${ctx.code})`;
        }
      }
    }
    if (node.textContent !== next) node.textContent = next;
    el.classList.toggle("segc-two-line", next.includes("\n"));
    el.dataset[SHOWN] = next;
    setTitle(el, title);
    setHeaderBadge(el, badge, title);
  }

  /** Small estimate label under a game-header price (or removed when not needed). */
  function setHeaderBadge(el, text, title) {
    const box = el.closest(".layout-game-header");
    if (!box) return;
    let b = box.parentElement.querySelector(":scope > .segc-gg-header");
    if (!text) {
      b?.remove();
      return;
    }
    if (!b) {
      b = document.createElement("span");
      b.className = "segc-est segc-gg-header";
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

  /* ---------- the user's own Steam price ---------- */

  const OWN = "segc-steam-own";
  let ownRequest = null; // { key, result }

  function steamAppId() {
    const a = document.querySelector('a[href*="store.steampowered.com/app/"]');
    const m = a && a.getAttribute("href").match(/store\.steampowered\.com\/app\/(\d{1,10})/);
    return m ? m[1] : null;
  }

  function steamCountry() {
    return page.state.detected?.country || page.state.localDetection?.country || null;
  }

  async function renderOwnSteamPrice() {
    const rows = [...document.querySelectorAll('.game-deals-item[data-shop-name="Steam"]')];
    const s = page.state.settings;
    const appid = steamAppId();
    const country = steamCountry();
    const show = enabled() && s.ggdealsSteamPrice && ctx && appid && country && rows.length;
    if (!show) {
      document.querySelectorAll(`.${OWN}`).forEach((n) => n.remove());
      return;
    }
    const key = `${appid}:${country}`;
    if (ownRequest?.key !== key) {
      ownRequest = { key, result: null };
      const response = await page.sendMessage({ type: "steam-app-price", appid, country });
      if (ownRequest.key !== key) return;
      ownRequest.result = response?.price || null;
    }
    const price = ownRequest.result;
    for (const row of rows) {
      let line = row.querySelector(`.${OWN}`);
      const text = ownPriceText(price, row);
      if (!text) {
        line?.remove();
        continue;
      }
      if (!line) {
        line = document.createElement("div");
        line.className = OWN;
        const anchor = row.querySelector(".price-info-with-label");
        (anchor?.parentElement || row).insertBefore(line, anchor ? anchor.nextSibling : null);
      }
      if (line.textContent !== text.label) line.textContent = text.label;
      if (line.title !== text.title) line.title = text.title;
    }
  }

  /** Text for the "your Steam price" line, or null when it adds nothing. */
  function ownPriceText(price, row) {
    if (!price || price.unavailable || price.free) return null;
    const regionId = page.steamRegionId();
    const region = regions.getRegion(regionId);
    // Same currency and same amount as GG.deals' own Steam offer: nothing to add.
    const ggValue = Number(row.getAttribute("data-deal-value"));
    if (price.currency === ctx.code && ctx.code === "USD" && Math.abs(ggValue - price.final) < 0.006) return null;
    const original = page.format(price.final, price.currency);
    const r = page.convertAmount(price.final, { from: price.currency });
    const estimate = r?.ok && price.currency !== page.state.settings.targetCurrency ? ` ≈ ${r.text}` : "";
    const discount = price.discountPercent ? ` (−${price.discountPercent}%)` : "";
    return {
      label: `Your Steam${region ? ` (${region.label})` : ""}: ${original}${discount}${estimate}`,
      title:
        "GG.deals doesn't have prices for every Steam region, so its Steam offer above may not be what Steam charges you. " +
        `This is Steam's own price for your Steam country (${steamCountry()}), checked within the last hour.` +
        (r?.ok ? `\n\n${r.title}` : ""),
    };
  }

  /* ---------- dynamic content (pop-ups, "show more", filters) ---------- */

  let timer = null;
  let queued = new Set();

  function flush() {
    timer = null;
    const items = queued;
    queued = new Set();
    items.forEach((n) => (n === document || n.isConnected) && processAll(n));
    renderOwnSteamPrice().catch(() => {});
  }

  function queue(n) {
    queued.add(n);
    if (!timer) timer = setTimeout(flush, 120);
  }

  function isOwn(n) {
    const el = n.nodeType === Node.ELEMENT_NODE ? n : n.parentElement;
    return !!el?.closest?.(`.${OWN}, .segc-gg-header`);
  }

  function onMutations(mutations) {
    for (const m of mutations) {
      if (isOwn(m.target)) continue;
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

  async function start() {
    await page.load();
    resolveContext();
    processAll();
    renderOwnSteamPrice().catch(() => {});
    new MutationObserver(onMutations).observe(document.body, { childList: true, subtree: true, characterData: true });
    page.onChange(() => {
      resolveContext();
      document.querySelectorAll("[data-segc-shown]").forEach(processItem);
      processAll();
      renderOwnSteamPrice().catch(() => {});
    });
  }

  SEGC.ggdeals = { processAll, resolveContext, selectedRegion, REGION_CURRENCY };
  start().catch((error) => console.error("[Game Currency Converter]", error));
})(globalThis);
