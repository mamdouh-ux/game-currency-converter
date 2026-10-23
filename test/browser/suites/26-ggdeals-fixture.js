// GG.deals on synthetic pages (1 USD = 50 XTS, 5% commission, rounded up to whole XTS).
const fs = require("node:fs");
const path = require("node:path");
const URL = "https://gg.deals/game/fixture-game/";
const FIXTURE = fs.readFileSync(path.join(__dirname, "..", "..", "fixtures", "ggdeals-game.html"), "utf8");

const norm = (s) => (s == null ? s : s.replace(/\u00a0/g, " ").trim());
// The visible amount of a price element (without its screen-reader label).
const value = (page, sel) =>
  page.$eval(sel, (e) => [...e.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent).join("").trim()).then(norm).catch(() => null);
const text = (page, sel) => page.$eval(sel, (e) => e.textContent).then(norm).catch(() => null);

module.exports = {
  name: "GG.deals (fixture)",
  async run({ h, server, check, sleep, patchSettings, getStorage }) {
    const { detected } = await getStorage(h, ["detected"]);
    const country = detected?.country;
    await h.worker.evaluate(
      (key) => chrome.storage.session.set({ [key]: { at: Date.now(), value: { currency: "USD", initial: 45, final: 13.5, discountPercent: 70 } } }),
      `steamPrice:999999:${country}`
    );
    const page = await server.open(h.browser, URL, { html: FIXTURE });
    await sleep(1500);

    check("current price converted, screen-reader label kept", (await value(page, "#row-steam .price")) === "$18.00 ≈ XTS 945" && /^Current price:/.test(await text(page, "#row-steam .price")), await value(page, "#row-steam .price"));
    check("price before discount converted", (await value(page, "#row-steam .base-price")) === "$60.00 ≈ XTS 3,150", await value(page, "#row-steam .base-price"));
    check("GG.deals '~' estimate converted, '~' kept", (await value(page, "#row-key .price")) === "~$15.00 ≈ XTS 788", await value(page, "#row-key .price"));
    check("fee label untouched", (await text(page, ".label-fee")) === "with ~$1.00 fee");
    check("row price that disagrees with the row's own number: left alone", (await value(page, "#row-mismatch .price")) === "$10.00");
    check("discounts, filters and prose untouched", (await text(page, ".discount")) === "-70%" && (await text(page, "a[href='#']")) === "Under $5" && (await text(page, "#prose")) === "The lowest price for Fixture Game is $15.00 at a keyshop.");
    check("tooltip on prices untouched", (await page.$eval("#row-key .price", (e) => e.getAttribute("data-tippy-content"))) === "Price with fee: ~$15.00");

    const hdr = await page.$eval("#hdr-official", (e) => ({ v: [...e.querySelector(".price").childNodes].map((n) => n.textContent).join(""), b: e.querySelector(".segc-gg-header")?.textContent }));
    check("game header: big price kept, estimate as a small label", hdr.v === "$18.00" && norm(hdr.b) === "≈ XTS 945", JSON.stringify(hdr));
    const hist = norm(await page.$eval("#hdr-hist", (e) => e.querySelector(".segc-gg-header")?.textContent ?? null));
    check("header 'Historical Low' marked as today's rate (*)", hist === "≈ XTS 630*", hist);
    check("'all time low' (ended) marked *", (await value(page, "#low-ended .price")) === "$13.00\n≈ XTS 683*", JSON.stringify(await value(page, "#low-ended .price")));
    check("'12 months low' that is currently active: no *", (await value(page, "#low-active .price")) === "$15.00\n≈ XTS 788", JSON.stringify(await value(page, "#low-active .price")));
    check("narrow boxes use two lines", (await page.$eval("#low-ended .price", (e) => e.classList.contains("segc-two-line"))) === true);
    check("bundle tier converted", (await value(page, "#bundle-table-1 .price-inner")) === "$10.00\n≈ XTS 525", JSON.stringify(await value(page, "#bundle-table-1 .price-inner")));
    check("pop-up loaded later converted", (await value(page, "#popup")) === "$8.00 ≈ XTS 420", await value(page, "#popup"));

    const own = await text(page, "#row-steam .segc-steam-own");
    check("your own Steam price under GG.deals' Steam offer", /^Your Steam \(.+\): \$13\.50 \(−70%\) ≈ XTS 709$/.test(own || ""), own);
    check("no Steam line on other shops", (await page.$$("#row-key .segc-steam-own")).length === 0);

    const idle = await require("../idle")(page);
    check("settled page: no update loop", idle === 0, `${idle} mutations in 2 s`);

    await patchSettings(h, { ggdealsSteamPrice: false });
    await sleep(500);
    check("Steam price option off: line removed", (await page.$$(".segc-steam-own")).length === 0);
    await patchSettings(h, { ggdealsSteamPrice: true, display: "converted" });
    await sleep(500);
    check("'Show … only': estimates replace prices, '~' kept", (await value(page, "#row-steam .price")) === "XTS 945" && (await value(page, "#row-key .price")) === "~XTS 788", [await value(page, "#row-steam .price"), await value(page, "#row-key .price")].join(" | "));
    check("'Show … only': header shows the estimate itself", (await value(page, "#hdr-official .price")) === "XTS 945" && (await page.$$("#hdr-official .segc-gg-header")).length === 0);
    await patchSettings(h, { display: "both", sites: { steamStore: true, steamCommunity: true, steamdb: true, epic: true, ggdeals: false } });
    await sleep(500);
    check("GG.deals switched off: originals restored, labels removed", (await value(page, "#row-steam .price")) === "$18.00" && (await value(page, "#low-ended .price")) === "$13.00" && (await page.$$(".segc-gg-header, .segc-steam-own")).length === 0);
    await patchSettings(h, { sites: { steamStore: true, steamCommunity: true, steamdb: true, epic: true, ggdeals: true } });
    await page.close();

    // Brazil region: prices in R$ with a decimal comma; the row number is in USD (not compared).
    const br = await server.open(h.browser, "https://gg.deals/game/fixture-br/", {
      html: FIXTURE.replace('flag-regular-icon flag-regular-icon-us"></span></span> United States', 'flag-regular-icon flag-regular-icon-br"></span></span> Brazil')
        .replace("<span class=\"sr-only\">Current price: </span>$18.00</span></a>", "<span class=\"sr-only\">Current price: </span>R$ 90,00</span></a>"),
    });
    await sleep(1200);
    check("Brazil region: 'R$ 90,00' converted from BRL", (await value(br, "#row-steam .price")) === "R$ 90,00 ≈ XTS 945", await value(br, "#row-steam .price"));
    check("Brazil region: '$' amounts are not treated as reais", (await value(br, "#row-steam .base-price")) === "$60.00");
    await br.close();

    // Region with no known currency: nothing converted.
    const unknown = await server.open(h.browser, "https://gg.deals/game/fixture-xx/", {
      html: FIXTURE.replace('flag-regular-icon flag-regular-icon-us"></span></span> United States', 'flag-regular-icon flag-regular-icon-xx"></span></span> Somewhere'),
    });
    await sleep(1000);
    check("unknown region: nothing converted", (await value(unknown, "#row-steam .price")) === "$18.00");
    await unknown.close();
  },
};
