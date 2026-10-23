/**
 * Steam Store / Community price conversion.
 *
 * Only the text of price elements matched by known selectors (src/data/selectors.js) is
 * changed, and only the part that looks like "<source symbol> <number>". The original
 * text is kept in data attributes so conversion is never applied twice and can be undone.
 */
(function (root) {
  const SEGC = root.SEGC;
  const page = SEGC.page;
  const { money } = SEGC;

  const ORIG = "segcOrig"; // dataset key: original text of the price text node
  const SHOWN = "segcShown"; // dataset key: text we last wrote
  const TITLE = "segcTitle"; // dataset key: element's own title before ours

  const hostname = location.hostname;
  const siteKey = hostname === "steamcommunity.com" ? "steamCommunity" : "steamStore";
  const commonSelector = COMMON_SELECTORS.join(",");
  const noCommissionSelector = TAX_IGNORED_SELECTORS.join(",");
  // Never touch other regions' prices inserted by Augmented Steam, or our own nodes.
  const EXCLUDED_ANCESTORS = ".es_regional_container, .segc-tp";

  let symbolRegex = null;
  let symbolRegexFor = null;

  function symbolsFor(code) {
    return [...new Set([].concat(allCurrencies[code] || [], code).filter(Boolean))];
  }

  /** Regex matching "<symbol> 1,234.56" or "1.234,56 <symbol>" for the source currency. */
  function sourceRegex(code) {
    if (symbolRegexFor === code) return symbolRegex;
    symbolRegex = new RegExp(money.priceRegexSource(symbolsFor(code), code), "gu");
    symbolRegexFor = code;
    return symbolRegex;
  }

  function firstTextNode(el) {
    for (let n = el.firstChild; n; n = n.nextSibling) {
      if (n.nodeType === Node.TEXT_NODE && n.textContent.trim()) return n;
    }
    return null;
  }

  function siteEnabled() {
    const s = page.state.settings;
    return s.enabled && s.sites[siteKey];
  }

  /** Build converted text for one original string, or null if nothing could be converted. */
  function convertText(original, el) {
    const from = page.sourceCurrency();
    if (!from) return null;
    const info = CURRENCY_INFORMATIONS.find((c) => c.abbr === from);
    const parseOpts = info?.format
      ? { decimal: info.format.decimal, thousand: info.format.thousand, places: info.format.places }
      : {};
    // Wallet balances and Community Market values are not card charges.
    const applyCommission =
      !el.matches(noCommissionSelector) && !(siteKey === "steamCommunity" && el.dataset.segcLeaf !== undefined);
    let converted = original;
    let count = 0;
    let title = "";
    const regex = sourceRegex(from);
    regex.lastIndex = 0;
    for (const match of original.matchAll(regex)) {
      const amount = money.parseAmount(match[1] ?? match[2], parseOpts);
      if (amount === null) continue;
      const r = page.convertAmount(amount, { applyCommission });
      if (!r.ok) return null; // no trustworthy rate: leave the price alone
      const replacement = page.state.settings.display === "both" ? `${match[0].trim()} ≈ ${r.text}` : r.text;
      converted = converted.replace(match[0], replacement);
      title = title ? `${title}\n\n${r.title}` : r.title;
      count++;
    }
    return count ? { text: converted, title } : null;
  }

  /** Convert (or restore) one price element. Safe to call repeatedly. */
  function processItem(el) {
    if (el.closest(EXCLUDED_ANCESTORS)) return;
    const node = firstTextNode(el);
    if (!node) return;
    const current = node.textContent;

    // First visit, or the page replaced the text since we last wrote it: that is the original.
    if (el.dataset[SHOWN] === undefined || current !== el.dataset[SHOWN]) el.dataset[ORIG] = current;
    const original = el.dataset[ORIG];
    const result = siteEnabled() ? convertText(original, el) : null;
    const next = result ? result.text : original;

    if (node.textContent !== next) node.textContent = next;
    el.dataset[SHOWN] = next;
    setTitle(el, result?.title);
  }

  function setTitle(el, title) {
    if (title) {
      if (el.dataset[TITLE] === undefined) el.dataset[TITLE] = el.getAttribute("title") || "";
      el.setAttribute("title", `${title}\n\nOriginal: ${el.dataset[ORIG].trim()}`);
    } else if (el.dataset[TITLE] !== undefined) {
      if (el.dataset[TITLE]) el.setAttribute("title", el.dataset[TITLE]);
      else el.removeAttribute("title");
      delete el.dataset[TITLE];
    }
  }

  /* ---------- fallback for unknown/new Steam class names ---------- */

  // Elements whose *entire* text is one price in the source currency, e.g. "$9.99" or
  // "1.234,56€". Steam renames its React CSS classes every few months; this keeps
  // prices converting without matching dollar amounts inside sentences.
  const LEAF_SKIP = "script, style, textarea, input, select, [contenteditable], .es_regional_container, .segc-tp, .steamdb_prices, .itad-pricing";
  let leafRegex = null;
  let leafRegexFor = null;

  function exactPriceRegex(code) {
    if (leafRegexFor === code) return leafRegex;
    leafRegex = new RegExp(`^\\s*(?:${money.priceRegexSource(symbolsFor(code), code)})\\s*$`, "u");
    leafRegexFor = code;
    return leafRegex;
  }

  function priceLeaves(scope) {
    const from = page.sourceCurrency();
    if (!from || !scope) return [];
    const re = exactPriceRegex(from);
    const found = [];
    const rootNode = scope.nodeType === Node.ELEMENT_NODE || scope.nodeType === Node.DOCUMENT_NODE ? scope : null;
    if (!rootNode) return found;
    const walker = document.createTreeWalker(rootNode, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
      const t = walker.currentNode;
      const el = t.parentElement;
      if (!el || el.childElementCount || el.dataset[SHOWN] !== undefined) continue;
      if (!re.test(t.textContent) || el.closest(LEAF_SKIP)) continue;
      found.push(el);
    }
    return found;
  }

  function processAll(scope = document) {
    if (scope.matches?.(commonSelector) || scope.dataset?.segcLeaf !== undefined) processItem(scope);
    scope.querySelectorAll?.(commonSelector).forEach(processItem);
    priceLeaves(scope).forEach((el) => {
      if (!el.matches(commonSelector)) {
        el.dataset.segcLeaf = "";
        processItem(el);
      }
    });
  }

  /* ---------- dynamic pages ---------- */

  let queued = new Set();
  let scheduled = false;

  function queue(el) {
    queued.add(el);
    if (scheduled) return;
    scheduled = true;
    // Batch mutations; Steam's React pages update many nodes at once.
    requestAnimationFrame(flush);
    setTimeout(flush, 250); // rAF does not run in background tabs
  }

  function flush() {
    if (!scheduled) return;
    scheduled = false;
    const items = queued;
    queued = new Set();
    items.forEach((el) => el.isConnected && processAll(el));
  }

  function onMutations(mutations) {
    for (const m of mutations) {
      if (m.type === "characterData") {
        const host = m.target.parentElement?.closest(`${commonSelector}, [data-segc-leaf]`);
        if (host && m.target.textContent !== host.dataset[SHOWN]) queue(host);
        continue;
      }
      for (const n of m.addedNodes) {
        if (n.nodeType === Node.ELEMENT_NODE) queue(n);
        else if (n.nodeType === Node.TEXT_NODE && n.parentElement) {
          const host = n.parentElement.closest(`${commonSelector}, [data-segc-leaf]`) || n.parentElement;
          if (n.textContent !== host.dataset[SHOWN]) queue(host);
        }
      }
    }
  }

  async function start() {
    await page.load();
    await SEGC.steamDetect.detect();
    const reason = page.blockedReason();
    if (reason) page.log(`not converting yet: ${reason}`);
    processAll();
    new MutationObserver(onMutations).observe(document, { childList: true, subtree: true, characterData: true });
    page.onChange(() => {
      symbolRegexFor = null;
      leafRegexFor = null;
      document.querySelectorAll("[data-segc-shown]").forEach(processItem);
      processAll();
    });
    SEGC.thirdParty?.start();
  }

  SEGC.steam = { processItem, processAll, convertText };
  start().catch((error) => console.error("[Game Currency Converter]", error));
})(globalThis);
