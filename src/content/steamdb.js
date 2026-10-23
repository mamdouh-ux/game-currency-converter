/**
 * SteamDB.info price conversion.
 *
 * SteamDB shows many currencies and regions on one page, plus USD comparison values,
 * percentages and other numbers. Only prices that are positively identified as being in
 * the user's pricing region (e.g. "LATAM – U.S. Dollar", SteamDB code "ar") are
 * converted:
 *
 *  1. Regional price table: the row whose data-cc is the region (current + lowest price).
 *  2. Everything else (summary block, package/bundle lists, sales table, "all-time low"
 *     labels) only when SteamDB's selected display currency is that same region.
 *
 * SteamDB's own text is left in place; an estimate badge is added next to it ("both"),
 * or the price text is swapped for the estimate ("converted", original on hover).
 * Nothing is fetched from SteamDB; only the page the user is viewing is read.
 */
(function (root) {
  const SEGC = root.SEGC;
  const page = SEGC.page;
  const { money, regions } = SEGC;

  const BADGE = "segc-est";
  const DONE = "segcFor"; // dataset key on a host: the text the current badge was made for

  /* ---------- what is on this page ---------- */

  function selectedCc() {
    const fromPicker = document.querySelector("#js-currency-selector .btn-primary[data-cc]")?.dataset.cc;
    const fromSalesFilter =
      document.querySelector('#js-select-cc input[name="cc"]:checked')?.value ||
      document.querySelector("#js-select-cc[data-default]")?.dataset.default;
    const fromTable = document.querySelector("tr.table-prices-current td.price-line[data-cc]")?.dataset.cc;
    return (fromPicker || fromSalesFilter || fromTable || "").toLowerCase() || null;
  }

  function regionContext() {
    const region = regions.getRegion(page.steamRegionId());
    if (!region?.steamdb) return null;
    const info = typeof CURRENCY_INFORMATIONS !== "undefined" ? CURRENCY_INFORMATIONS.find((c) => c.abbr === region.currency) : null;
    const symbols = [...new Set([].concat(allCurrencies[region.currency] || [], info?.symbol || [], region.currency))];
    return {
      region,
      symbols,
      format: info?.format ? { decimal: info.format.decimal, thousand: info.format.thousand, places: info.format.places } : {},
      pageInRegion: selectedCc() === region.steamdb,
    };
  }

  function enabled() {
    const s = page.state.settings;
    return s.enabled && s.sites.steamdb;
  }

  /* ---------- finding prices ---------- */

  /** First direct text node of `el` that contains a price in the region currency. */
  function priceTextNode(el, ctx) {
    for (let n = el.firstChild; n; n = n.nextSibling) {
      if (n.nodeType === Node.TEXT_NODE && findIn(n.textContent, ctx)) return n;
    }
    return null;
  }

  function findIn(text, ctx) {
    return money.findPrice(text, { symbols: ctx.symbols, ...ctx.format });
  }

  /** Cross-check against SteamDB's machine-readable price in cents, when present. */
  function matchesCents(el, amount) {
    const raw = el.getAttribute("data-sort");
    if (raw === null || raw === "" || !/^\d+$/.test(raw)) return true;
    return Math.round(amount * 100) === Number(raw);
  }

  /**
   * Collect { host, node, anchor, historical, block } for every price to convert.
   * host: element owning the text node; anchor: element the badge is placed after/in.
   */
  function collect(ctx) {
    const items = [];
    const add = (host, opts = {}) => {
      if (!host || host.closest(`.${BADGE}`)) return;
      const node = priceTextNode(host, ctx);
      if (!node) return;
      const found = findIn(node.textContent, ctx);
      if (opts.cents && !matchesCents(opts.cents, found.amount)) return;
      items.push({ host, node, historical: !!opts.historical, place: opts.place || "end", block: !!opts.block });
    };

    // 1. Regional table: only the row for the chosen region.
    document.querySelectorAll("table.table-prices tbody tr").forEach((row) => {
      const label = row.querySelector("td.price-line[data-cc]");
      if (label?.dataset.cc?.toLowerCase() !== ctx.region.steamdb) return;
      const cells = [...row.children];
      const current = cells[1];
      if (current && !current.hasAttribute("data-sort") && !current.classList.contains("price-discount")) add(current);
      const lowest = cells.length > 2 ? cells[cells.length - 1] : null;
      if (lowest && lowest !== current && lowest.hasAttribute("title")) add(lowest, { historical: true });
    });

    if (!ctx.pageInRegion) return items;

    // 2a. Summary block ("Current Price" / "Lowest Recorded Price").
    document.querySelectorAll(".single-price-block .single-price-line").forEach((line) => {
      const label = line.querySelector(":scope > b")?.textContent || "";
      const span = line.querySelector(":scope > span");
      if (/current price/i.test(label)) add(span);
      else if (/lowest/i.test(label)) add(span, { historical: true });
    });

    // 2b. Package / bundle / app lists: "<initial> $13.49 at -70%" in a cell with data-sort (cents).
    document.querySelectorAll("tr.package > td[data-sort], tr.bundle > td[data-sort], tr.app > td[data-sort]").forEach((td) => {
      if (td.closest(".table-sales")) return;
      const node = priceTextNode(td, ctx);
      if (!node || !/\bat\b/.test(node.textContent)) return;
      add(td, { cents: td });
      td.querySelectorAll(":scope > .price-initial").forEach((initial) => add(initial, { place: "inside" }));
    });

    // 2c. Sales table: the column titled "Price".
    document.querySelectorAll("table.table-sales").forEach((table) => {
      const headers = [...table.querySelectorAll("thead th")];
      const col = headers.findIndex((th) => (th.querySelector(".dt-column-title")?.textContent || th.textContent).trim() === "Price");
      if (col < 0) return;
      table.querySelectorAll("tbody tr").forEach((row) => {
        const cell = row.children[col];
        if (cell) add(cell, { cents: cell, block: true });
      });
    });

    // 2d. "all-time low: <b>$0.65</b> at -90%" / "2-year low: <b>$5.24</b>"
    document.querySelectorAll(".cat-red-low > b, .cat-new-low > b").forEach((b) => {
      if (/low/i.test(b.parentElement.textContent)) add(b, { historical: true, place: "after" });
    });

    return items;
  }

  /* ---------- rendering ---------- */

  function render(item, ctx) {
    const { host, node } = item;
    // Original text of this node: remembered so "converted" mode can be undone.
    if (host.dataset.segcShown === undefined || node.textContent !== host.dataset.segcShown) {
      host.dataset.segcOrig = node.textContent;
    }
    const original = host.dataset.segcOrig;
    const found = findIn(original, ctx);
    const r = found && page.convertAmount(found.amount, { from: ctx.region.currency, historical: item.historical });
    const badge = existingBadge(item);

    if (!r?.ok) {
      restore(item, badge);
      return;
    }
    const tooltip = `${r.title}\n\nSteamDB price (${ctx.region.label}): ${found.match}`;

    if (page.state.settings.display === "converted") {
      badge?.remove();
      const next = original.replace(found.match, r.text + (item.historical ? "*" : ""));
      if (node.textContent !== next) node.textContent = next;
      host.dataset.segcShown = next;
      setHostTitle(host, tooltip);
      host.dataset[DONE] = original;
      return;
    }

    if (node.textContent !== original) node.textContent = original;
    host.dataset.segcShown = original;
    setHostTitle(host, null);
    const el = badge || document.createElement("span");
    const className = BADGE + (item.block ? " segc-block" : "") + (item.historical ? " segc-historical" : "") + (r.result.freshness === "stale" ? " segc-stale" : "");
    const text = `≈ ${r.text}${item.historical ? "*" : ""}`;
    // Only write what changed: every write is a DOM mutation that would trigger another scan.
    if (el.className !== className) el.className = className;
    if (el.textContent !== text) el.textContent = text;
    if (el.title !== tooltip) el.title = tooltip;
    const label = `Estimated ${r.text}${item.historical ? " at today's rate" : ""}`;
    if (el.getAttribute("aria-label") !== label) el.setAttribute("aria-label", label);
    if (!badge) place(item, el);
    host.dataset[DONE] = original;
  }

  /** Our tooltip on SteamDB's own element, keeping (and later restoring) its own title. */
  function setHostTitle(host, text) {
    if (text) {
      if (host.dataset.segcTitle === undefined) host.dataset.segcTitle = host.getAttribute("title") ?? "";
      const own = host.dataset.segcTitle;
      const next = own ? `${own}\n\n${text}` : text;
      if (host.getAttribute("title") !== next) host.setAttribute("title", next);
    } else if (host.dataset.segcTitle !== undefined) {
      if (host.dataset.segcTitle) host.setAttribute("title", host.dataset.segcTitle);
      else host.removeAttribute("title");
      delete host.dataset.segcTitle;
    }
  }

  function place(item, el) {
    if (item.place === "after") item.host.after(el);
    else item.host.appendChild(el);
  }

  function existingBadge(item) {
    const candidate = item.place === "after" ? item.host.nextElementSibling : item.host.lastElementChild;
    return candidate?.classList.contains(BADGE) ? candidate : null;
  }

  function restore(item, badge) {
    badge?.remove();
    const { host, node } = item;
    if (host.dataset.segcOrig !== undefined && node.textContent !== host.dataset.segcOrig) node.textContent = host.dataset.segcOrig;
    host.dataset.segcShown = host.dataset.segcOrig ?? node.textContent;
    setHostTitle(host, null);
    delete host.dataset[DONE];
  }

  /** Remove everything we added (extension turned off for SteamDB, or region changed). */
  function clearAll() {
    document.querySelectorAll(`.${BADGE}`).forEach((b) => b.remove());
    document.querySelectorAll("[data-segc-orig]").forEach((host) => {
      for (let n = host.firstChild; n; n = n.nextSibling) {
        if (n.nodeType === Node.TEXT_NODE && n.textContent === host.dataset.segcShown) {
          n.textContent = host.dataset.segcOrig;
          break;
        }
      }
      setHostTitle(host, null);
      delete host.dataset.segcOrig;
      delete host.dataset.segcShown;
      delete host.dataset[DONE];
    });
  }

  let lastKey = null;
  function scan() {
    const ctx = enabled() ? regionContext() : null;
    // A different region/mode/currency invalidates everything shown so far.
    const s = page.state.settings;
    const key = ctx ? [ctx.region.id, ctx.pageInRegion, s.display, s.targetCurrency, s.rounding].join("|") : "off";
    if (key !== lastKey) {
      clearAll();
      lastKey = key;
    }
    if (!ctx) return;
    for (const item of collect(ctx)) render(item, ctx);
  }

  /* ---------- dynamic content (DataTables paging/sorting/filtering, currency picker) ---------- */

  let timer = null;
  function schedule() {
    if (!timer) timer = setTimeout(() => {
      timer = null;
      scan();
    }, 150);
  }

  function ownMutation(m) {
    // Attribute changes only matter on SteamDB's currency picker.
    if (m.type === "attributes") return !m.target.closest?.("#js-currency-selector, #js-select-cc");
    const target = m.target.nodeType === 1 ? m.target : m.target.parentElement;
    if (target?.closest(`.${BADGE}`)) return true; // inside one of our badges
    const nodes = [...m.addedNodes, ...m.removedNodes];
    return nodes.length > 0 && nodes.every((n) => n.nodeType === 1 && n.classList.contains(BADGE));
  }

  async function start() {
    await page.load();
    scan();
    page.onChange(() => {
      lastKey = null; // settings or rates changed: redraw everything
      scan();
    });
    new MutationObserver((mutations) => {
      if (mutations.every(ownMutation)) return;
      schedule();
    }).observe(document.body, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ["class", "data-default"] });
    // Radio buttons change state without an attribute mutation.
    document.addEventListener("change", (e) => e.target.closest?.("#js-select-cc") && schedule());
  }

  SEGC.steamdb = { scan, collect, selectedCc, regionContext };
  start().catch((error) => console.error("[Game Currency Converter]", error));
})(globalThis);
