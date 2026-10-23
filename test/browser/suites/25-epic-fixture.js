// Epic Games Store on a synthetic page with fixed rates (1 USD = 50 XTS, 5% commission).
const URL = "https://store.epicgames.com/en-US/p/fixture-game";

const norm = (s) => (s == null ? s : s.replace(/[\u00a0⁦-⁩]/g, (c) => (c === "\u00a0" ? " " : "")).trim());
const text = async (page, sel) => norm(await page.$eval(sel, (e) => e.textContent).catch(() => null));

module.exports = {
  name: "Epic Games Store (fixture)",
  async run({ h, server, check, sleep, patchSettings, getStorage }) {
    const page = await server.open(h.browser, URL, { file: "epic-product.html" });
    await sleep(1500);

    const { epicCurrency } = await getStorage(h, ["epicCurrency"]);
    check("page currency read from the page's own data (USD)", epicCurrency?.code === "USD", JSON.stringify(epicCurrency));
    check("current price converted", (await text(page, "#now")) === "$17.99 ≈ XTS 945", await text(page, "#now"));
    check("crossed-out original price converted", (await text(page, "#was")) === "$39.99 ≈ XTS 2,100", await text(page, "#was"));
    const wasTitle = await page.$eval("#was", (e) => e.title);
    check("original price marked as 'before discount' in tooltip", /before discount/.test(wasTitle));
    check("editions converted (incl. struck-through)", (await text(page, "#ed1")) === "$19.99 ≈ XTS 1,050" && (await text(page, "#ed2-was")) === "$59.99 ≈ XTS 3,150" && (await text(page, "#ed2")) === "$29.99 ≈ XTS 1,575");
    check("add-on converted", (await text(page, "#dlc")) === "$9.99 ≈ XTS 525", await text(page, "#dlc"));
    check("'Free' and 'Owned' untouched", (await text(page, "#free")) === "Free" && (await text(page, "#owned")) === "Owned");
    check("discount badge untouched", (await text(page, ".badge")) === "-50%");
    check("rating and review count untouched", (await text(page, '[aria-label="Rating"]')) === "4.5" && (await text(page, "#reviews")) === "12,345 ratings");
    check("dollar amount in a sentence untouched", (await text(page, "#sentence")) === "Save $20.00 when you buy the bundle.");
    check("product ID untouched", (await text(page, "#id")) === "Product ID 1999");
    check("reward amount converted without bank commission", (await text(page, "#reward-amount")) === "$1.00 ≈ XTS 50", await text(page, "#reward-amount"));
    check("price added later (single-page app) converted", (await text(page, "#late")) === "$4.99 ≈ XTS 262", await text(page, "#late"));
    const title = await page.$eval("#now", (e) => e.title);
    check("tooltip names Epic and the source currency", /Epic Games Store price: \$17\.99 \(USD\)/.test(title) && /5% bank commission/.test(title));

    const idle = await require("../idle")(page);
    check("settled page: no update loop", idle === 0, `${idle} mutations in 2 s`);

    await patchSettings(h, { display: "converted" });
    await sleep(500);
    check("'Show XTS only' on Epic", (await text(page, "#now")) === "XTS 945", await text(page, "#now"));
    // GBP is in the fixed test rates (switching to a currency without a rate would make
    // the extension fetch live rates and the expected numbers would drift).
    await patchSettings(h, { display: "both", targetCurrency: "GBP" });
    await sleep(500);
    check("other target currency (USD→GBP, keeps pence) without reload", (await text(page, "#now")) === "$17.99 ≈ £15.11", await text(page, "#now"));
    await patchSettings(h, { targetCurrency: "XTS", sites: { steamStore: true, steamCommunity: true, steamdb: true, epic: false } });
    await sleep(500);
    check("Epic switched off: original prices restored", (await text(page, "#now")) === "$17.99" && (await text(page, "#was")) === "$39.99");
    await patchSettings(h, { sites: { steamStore: true, steamCommunity: true, steamdb: true, epic: true } });
    await sleep(500);
    check("Epic switched on again", (await text(page, "#now")) === "$17.99 ≈ XTS 945");
    await page.close();

    // No page data (as on real Epic pages saved from a browser): the currency is inferred
    // from how prices are written in the page's language.
    const bare = await server.open(h.browser, "https://store.epicgames.com/browse", {
      html: '<!doctype html><html lang="en-US"><body><span id="p">$9.99</span><span>PEGI 18</span><span>7+</span></body></html>',
    });
    await sleep(1000);
    check("no page data, English page: '$' identified as USD", (await text(bare, "#p")) === "$9.99 ≈ XTS 525", await text(bare, "#p"));
    await bare.close();

    // Same sign, different currency: in Mexican Spanish "$" is the peso.
    const mx = await server.open(h.browser, "https://store.epicgames.com/es-MX/browse", {
      html: '<!doctype html><html lang="es-MX"><body><span id="p">$199.00</span></body></html>',
    });
    await sleep(1000);
    check("Mexican Spanish page: '$' identified as MXN, not USD", (await text(mx, "#p")) === "$199.00 ≈ XTS 581", await text(mx, "#p"));
    await mx.close();

    // Signs of two different currencies on one page: never guess.
    const mixed = await server.open(h.browser, "https://store.epicgames.com/browse?mixed", {
      html: '<!doctype html><html lang="en-US"><body><span id="p">$9.99</span><span id="q">€5.00</span></body></html>',
    });
    await sleep(1000);
    check("mixed currency signs, no page data: nothing converted", (await text(mixed, "#p")) === "$9.99" && (await text(mixed, "#q")) === "€5.00");
    await mixed.close();

    // Cart summary: negative "Sale Discount" keeps its sign; $0.00 balances are left alone.
    const cart = await server.open(h.browser, "https://store.epicgames.com/cart", {
      html: '<!doctype html><html lang="en-US"><body><div><span id="bal">$0.00</span><span>Epic Rewards</span></div>' +
        '<div><span>Price</span><span id="price">$102.98</span><span>Sale Discount</span><span id="disc">-$66.40</span><span>Taxes</span><span id="tax">Calculated at Checkout</span><span>Subtotal</span><span id="sub">$36.58</span></div></body></html>',
    });
    await sleep(1000);
    check("cart price, discount (negative) and subtotal add up", (await text(cart, "#price")) === "$102.98 ≈ XTS 5,407" && (await text(cart, "#disc")) === "-$66.40 ≈ -XTS 3,486" && (await text(cart, "#sub")) === "$36.58 ≈ XTS 1,921", [await text(cart, "#price"), await text(cart, "#disc"), await text(cart, "#sub")].join(" | "));
    check("taxes text untouched (nothing invented)", (await text(cart, "#tax")) === "Calculated at Checkout");
    check("$0.00 rewards balance left alone", (await text(cart, "#bal")) === "$0.00");
    await cart.close();

    // A EUR storefront page (German locale formatting).
    const eur = await server.open(h.browser, "https://store.epicgames.com/de/p/fixture", {
      html: '<!doctype html><html lang="de"><head><script type="application/ld+json">{"offers":{"priceCurrency":"EUR"}}</script></head><body><span id="p">19,99 €</span><span id="usd">$5.00</span></body></html>',
    });
    await sleep(1000);
    check("EUR page with German formatting (19,99 €)", (await text(eur, "#p")) === "19,99 € ≈ XTS 1,167", await text(eur, "#p"));
    check("a '$' amount on a EUR page is not treated as euros", (await text(eur, "#usd")) === "$5.00");
    await eur.close();
  },
};
