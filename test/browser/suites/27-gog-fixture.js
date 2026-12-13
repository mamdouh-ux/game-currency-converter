// GOG on synthetic pages (1 USD = 50 XTS, 1 USD = 0.9 EUR, 5% commission, rounded up to whole XTS).
const fs = require("node:fs");
const path = require("node:path");
const FIX = (f) => fs.readFileSync(path.join(__dirname, "..", "..", "fixtures", f), "utf8");
const PRODUCT = FIX("gog-product.html");
const CATALOG = FIX("gog-catalog.html");

const norm = (s) => (s == null ? s : s.replace(/\u00a0/g, " ").trim());
const text = (page, sel) => page.$eval(sel, (e) => e.textContent).then(norm).catch(() => null);
// What the visitor sees: the stylesheet's sign plus the element's text.
const seen = (page, sel) =>
  page
    .$eval(sel, (e) => {
      const c = (w) => {
        const s = getComputedStyle(e, w);
        const m = s.display !== "none" && s.content.match(/^"(.*)"$/);
        return m ? m[1] : "";
      };
      return c("::before") + e.textContent + c("::after");
    })
    .then(norm)
    .catch(() => null);

const SITES = { steamStore: true, steamCommunity: true, steamdb: true, epic: true, ggdeals: true };

module.exports = {
  name: "GOG (fixture)",
  async run({ h, server, check, sleep, patchSettings }) {
    /* ---------- older product page: signs from the stylesheet ---------- */
    const p = await server.open(h.browser, "https://www.gog.com/en/game/fixture_game", { html: PRODUCT });
    await sleep(1500);

    const badge = () => text(p, "#buy + .segc-gog-buy");
    check("buy box: GOG's big price kept, estimate as a label under it", (await seen(p, "#final")) === "$ 17.99" && (await badge()) === "≈ XTS 945", [await seen(p, "#final"), await badge()].join(" | "));
    check("buy box: price before discount kept, estimate in its tooltip", (await seen(p, "#base")) === "$ 59.99" && /≈|XTS 3,150/.test((await p.$eval("#base", (e) => e.title)) || ""), await p.$eval("#base", (e) => e.title));
    check("stylesheet sign hidden while our text carries it (no '$ $')", (await p.$eval("#lowest", (e) => getComputedStyle(e, "::before").content)) === "none");
    check("lowest price in the last 30 days marked *", (await seen(p, "#lowest")) === "$ 17.99 ≈ XTS 945*", await seen(p, "#lowest"));
    check("cart total converted", (await seen(p, "#cart-total")) === "$ 12.50 ≈ XTS 657", await seen(p, "#cart-total"));
    check("cart item count untouched", (await seen(p, "#cart-count")) === "$ 2", await seen(p, "#cart-count"));
    check("edition price converted", (await seen(p, "#edition")) === "$ 31.99\n≈ XTS 1,680", JSON.stringify(await seen(p, "#edition")));
    check("DLC tile prices converted", (await seen(p, "#tile-base")) === "$ 29.99\n≈ XTS 1,575" && (await seen(p, "#tile-final")) === "$ 4.99\n≈ XTS 262", [await seen(p, "#tile-base"), await seen(p, "#tile-final")].join(" | "));
    check("DLC row (fixed height): estimate on the same line as the price paid", (await seen(p, "#list-final")) === "$ 2.55 ≈ XTS 134", await seen(p, "#list-final"));
    check("DLC row: struck-through price kept, estimate in its tooltip", (await seen(p, "#list-base")) === "$ 16.99" && /XTS 892/.test((await p.$eval("#list-base", (e) => e.title)) || ""), await p.$eval("#list-base", (e) => e.title));
    check("zero price and 'Free' untouched", (await seen(p, "#tile-zero")) === "$ 0.00" && (await seen(p, "#free")) === "$ Free");
    check("prose untouched", (await text(p, "#prose")) === "Save $5.00 when you buy the series.");
    check("price added later converted", (await seen(p, "#late")) === "$ 9.99\n≈ XTS 525", JSON.stringify(await seen(p, "#late")));
    check("tooltip explains the estimate", /GOG price: \$ 59\.99 \(USD\)/.test((await p.$eval("#base", (e) => e.title)) || "") && /before discount/i.test(await p.$eval("#base", (e) => e.title)));
    const idle = await require("../idle")(p);
    check("settled product page: no update loop", idle === 0, `${idle} mutations in 2 s`);

    await patchSettings(h, { display: "converted" });
    await sleep(500);
    check("'Show … only': estimate replaces the price, no stray sign", (await seen(p, "#final")) === "XTS 945" && (await seen(p, "#base")) === "XTS 3,150" && (await seen(p, "#lowest")) === "XTS 945*", [await seen(p, "#final"), await seen(p, "#base"), await seen(p, "#lowest")].join(" | "));
    check("'Show … only': no extra label in the buy box", (await p.$$(".segc-gog-buy")).length === 0);
    await patchSettings(h, { display: "both", sites: { ...SITES, gog: false } });
    await sleep(500);
    check("GOG switched off: originals and stylesheet signs restored", (await seen(p, "#final")) === "$ 17.99" && (await seen(p, "#cart-total")) === "$ 12.50" && (await p.$$(".segc-gog-plain, .segc-gog-buy")).length === 0);
    await patchSettings(h, { sites: { ...SITES, gog: true } });
    await sleep(500);
    check("switched back on: converted again", (await badge()) === "≈ XTS 945" && (await seen(p, "#cart-total")) === "$ 12.50 ≈ XTS 657");
    await p.close();

    // Euro page, sign after the number ("16,19 €").
    const eurProduct = PRODUCT.replace('class="productcard _prices-in-usd _price-currency-symbol-before"', 'class="productcard _prices-in-eur _price-currency-symbol-after"')
      .replace("menu-v3 menu-prices-in-usd menu-curr-symbol-before", "menu-v3 menu-prices-in-eur menu-curr-symbol-after")
      .replace('<option value="USD" selected="selected">USD</option>', '<option value="EUR" selected="selected">EUR</option><option value="USD">USD</option>')
      .replace('id="final" class="product-actions-price__final-amount _price">17.99', 'id="final" class="product-actions-price__final-amount _price">16,19');
    const pe = await server.open(h.browser, "https://www.gog.com/de/game/fixture_game", { html: eurProduct });
    await sleep(1200);
    check("euro product page: '16,19 €' converted from EUR", (await seen(pe, "#final")) === "16,19 €" && (await text(pe, "#buy + .segc-gog-buy")) === "≈ XTS 945", [await seen(pe, "#final"), await text(pe, "#buy + .segc-gog-buy")].join(" | "));
    check("euro product page: cart total '12.50 €' style, sign after", (await seen(pe, "#cart-total")) === "12.50 € ≈ XTS 730", await seen(pe, "#cart-total"));
    await pe.close();

    /* ---------- newer catalog/home pages: signs in the text ---------- */
    const c = await server.open(h.browser, "https://www.gog.com/en/games", { html: CATALOG });
    await sleep(1600);
    check("catalog tile: final and base prices converted (two lines)", (await text(c, "#t1-final")) === "$7.99\n≈ XTS 420" && (await text(c, "#t1-base")) === "$9.99\n≈ XTS 525", [await text(c, "#t1-final"), await text(c, "#t1-base")].join(" | "));
    check("featured (large) price converted", (await text(c, "#big-final")) === "$7.49\n≈ XTS 394" && (await text(c, "#big-base")) === "$14.99\n≈ XTS 787");
    check("tile rendered later converted", (await text(c, "#late")) === "$4.99\n≈ XTS 262", JSON.stringify(await text(c, "#late")));
    check("price updated in place re-converted", (await text(c, "#t2-final")) === "$15.99\n≈ XTS 840", JSON.stringify(await text(c, "#t2-final")));
    check("filter chip and prose untouched", (await text(c, "#range")) === "USD 0.00 - 20.00" && (await text(c, "#prose")) === "Games under $10.00 this week.");
    const idle2 = await require("../idle")(c);
    check("settled catalog page: no update loop", idle2 === 0, `${idle2} mutations in 2 s`);
    await c.close();

    // Euro catalog ("7,25 €"); a "$" amount on a euro page is not euros.
    const eurCatalog = CATALOG.replace("menu-prices-in-usd", "menu-prices-in-eur")
      .replace('<option value="USD" selected="selected">USD</option>', '<option value="EUR" selected="selected">EUR</option>')
      .replace('id="t1-final" class="final-value">$7.99', 'id="t1-final" class="final-value">7,25 €');
    const ce = await server.open(h.browser, "https://www.gog.com/de/games", { html: eurCatalog });
    await sleep(1200);
    check("euro catalog: '7,25 €' converted from EUR", (await text(ce, "#t1-final")) === "7,25 €\n≈ XTS 423", JSON.stringify(await text(ce, "#t1-final")));
    check("euro catalog: '$' amounts are not treated as euros", (await text(ce, "#t1-base")) === "$9.99");
    await ce.close();

    // Currency signals disagree (menu says EUR, footer says USD): nothing converted.
    const mixed = await server.open(h.browser, "https://www.gog.com/en/games?mixed", { html: CATALOG.replace("menu-prices-in-usd", "menu-prices-in-eur") });
    await sleep(1000);
    check("conflicting currency signals: nothing converted", (await text(mixed, "#t1-final")) === "$7.99");
    await mixed.close();

    // No currency on the page at all: nothing converted.
    const none = await server.open(h.browser, "https://www.gog.com/en/games?none", {
      html: CATALOG.replace("menu-prices-in-usd", "menu-v3--plain").replace(/<footer>[\s\S]*?<\/footer>/, ""),
    });
    await sleep(1000);
    check("no currency on the page: nothing converted", (await text(none, "#t1-final")) === "$7.99");
    await none.close();

    // Checkout is never touched.
    const co = await server.open(h.browser, "https://www.gog.com/en/checkout/fixture", { html: CATALOG });
    await sleep(1000);
    check("checkout page excluded", (await text(co, "#t1-final")) === "$7.99");
    await co.close();
  },
};
