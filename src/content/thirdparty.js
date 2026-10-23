/**
 * Optional (off by default): estimates next to prices that OTHER extensions add to Steam pages.
 *
 * Their text is never edited. A separate <span class="segc-tp"> is appended inside the price
 * box and is removed again when the option is turned off. Prices whose currency symbol does
 * not match the Steam store currency are skipped.
 */
(function (root) {
  const SEGC = root.SEGC;
  const page = SEGC.page;

  const TARGETS = [
    {
      // SteamDB extension: "SteamDB lowest recorded price is <b>$x</b> [at <b>-50%</b>]"
      selector: ".steamdb_prices_top > b",
      historical: true,
      source: "SteamDB extension (lowest recorded price)",
    },
    {
      // Augmented Steam: IsThereAnyDeal "Lowest price" and "Historical low"
      selector: ".itad-pricing__price",
      historical: (el) => {
        const label = el.previousElementSibling?.textContent || "";
        return /histor/i.test(label);
      },
      source: "Augmented Steam (IsThereAnyDeal)",
    },
  ];

  let observer = null;
  let timer = null;

  function enabled() {
    const s = page.state.settings;
    return s.enabled && s.thirdParty && (location.hostname === "steamcommunity.com" ? s.sites.steamCommunity : s.sites.steamStore);
  }

  function ownLabel(el) {
    const last = el.lastElementChild;
    return last?.classList.contains("segc-tp") ? last : null;
  }

  /** Text of the element without our own label. */
  function hostText(el) {
    let text = "";
    for (const n of el.childNodes) if (!(n.nodeType === 1 && n.classList.contains("segc-tp"))) text += n.textContent;
    return text.trim();
  }

  function annotate(el, target) {
    const label = ownLabel(el);
    if (!enabled()) {
      label?.remove();
      return;
    }
    const text = hostText(el);
    if (label && label.dataset.for === text) return; // already up to date

    const from = page.sourceCurrency();
    const amount = from && SEGC.steam?.convertText ? matchSourceAmount(text, from) : null;
    const historical = typeof target.historical === "function" ? target.historical(el) : target.historical;
    const r = amount === null ? null : page.convertAmount(amount, { historical });
    if (!r?.ok) {
      label?.remove();
      return;
    }
    const span = label || document.createElement("span");
    span.className = "segc-tp" + (historical ? " segc-historical" : "");
    span.dataset.for = text;
    span.textContent = `≈ ${r.text}${historical ? "*" : ""}`;
    span.title = `${r.title}\nShown by Game Currency Converter next to a price from ${target.source}.`;
    if (!label) el.appendChild(span);
  }

  /** The amount if `text` is a single price in the source currency, else null. */
  function matchSourceAmount(text, from) {
    // Reject text with more than one number (e.g. "$5.00 (CZK 115)" from a currency switch).
    if ((text.match(/\d[\d.,\s]*/g) || []).length !== 1) return null;
    const symbols = [...new Set([].concat(allCurrencies[from] || [], from))];
    const info = CURRENCY_INFORMATIONS.find((c) => c.abbr === from);
    const f = info?.format || {};
    return SEGC.money.findPrice(text, { symbols, decimal: f.decimal, thousand: f.thousand, places: f.places })?.amount ?? null;
  }

  function scan() {
    timer = null;
    for (const target of TARGETS) document.querySelectorAll(target.selector).forEach((el) => annotate(el, target));
  }

  function schedule() {
    if (!timer) timer = setTimeout(scan, 200);
  }

  function start() {
    scan();
    page.onChange(schedule);
    if (observer) return;
    observer = new MutationObserver((mutations) => {
      // Ignore mutations caused by our own labels.
      if (mutations.every((m) => m.target.closest?.(".segc-tp") || [...m.addedNodes].every((n) => n.classList?.contains("segc-tp")))) return;
      schedule();
    });
    observer.observe(document.body, { childList: true, subtree: true, characterData: true });
  }

  SEGC.thirdParty = { start, matchSourceAmount };
})(globalThis);
