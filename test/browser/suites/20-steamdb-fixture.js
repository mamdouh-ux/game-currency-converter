// SteamDB behaviour on synthetic pages that copy SteamDB's structure (1 USD = 50 XTS, 5%).
const APP_URL = "https://steamdb.info/app/999999/";
const SALES_URL = "https://steamdb.info/sales/";

// Estimates use non-breaking spaces; compare with normal spaces.
const badges = (page, sel) => page.$$eval(`${sel} .segc-est`, (els) => els.map((e) => e.textContent.replace(/\u00a0/g, " ")));
const cellText = (page, sel) => page.$eval(sel, (e) => [...e.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent).join("").trim().replace(/\u00a0/g, " "));

module.exports = {
  name: "SteamDB (fixture)",
  async run({ h, server, check, sleep, patchSettings }) {
    const page = await server.open(h.browser, APP_URL, { file: "steamdb-app.html" });
    await sleep(800);

    check("your region's row: current price estimate", JSON.stringify(await badges(page, "#row-mine td:nth-child(2)")) === '["≈ XTS 709"]', JSON.stringify(await badges(page, "#row-mine td:nth-child(2)")));
    check("your region's row: lowest price marked as today's rate (*)", JSON.stringify(await badges(page, "#row-mine td:last-child")) === '["≈ XTS 709*"]');
    check("your region's row: SteamDB's own USD comparison columns untouched", (await badges(page, "#row-mine td[data-sort]")).length === 0);
    check("another USD region's row (same $ amount) untouched", (await badges(page, "#row-other-usd")).length === 0);
    check("U.S. row untouched", (await badges(page, "#row-us")).length === 0);
    check("Brazilian Real row untouched", (await badges(page, "#row-brl")).length === 0);
    check("SteamDB's text is kept", (await cellText(page, "#row-mine td:nth-child(2)")) === "$13.50");
    const lowTitle = await page.$eval("#row-mine td:last-child", (e) => e.getAttribute("title"));
    check("SteamDB's own date tooltip kept", lowTitle === "18 June 2026", String(lowTitle));
    const badgeTitle = await page.$eval("#row-mine td:last-child .segc-est", (e) => e.title);
    check("estimate tooltip explains rate, fee, region and history caveat", /× 50\.0000 \+ 5% bank commission/.test(badgeTitle) && /LATAM – U\.S\. Dollar/.test(badgeTitle) && /TODAY's rate/.test(badgeTitle), badgeTitle.replace(/\n/g, " | "));

    check("summary: current price (page currency is your region)", JSON.stringify(await badges(page, "#summary .single-price-line:nth-child(1)")) === '["≈ XTS 709"]');
    check("summary: lowest price marked historical", JSON.stringify(await badges(page, "#summary .single-price-line:nth-child(2)")) === '["≈ XTS 709*"]');
    check("package list: price and pre-discount price", JSON.stringify(await badges(page, "#pkg-ok")) === '["≈ XTS 2,363","≈ XTS 709"]', JSON.stringify(await badges(page, "#pkg-ok")));
    check("package list: skipped when SteamDB's cents value disagrees", (await badges(page, "#pkg-mismatch")).length === 0);
    check("package list: dates and billing types untouched", (await badges(page, "#pkg-billing")).length === 0);
    check("dollar amount in prose untouched", (await badges(page, "#prose")).length === 0);
    const idle = await require("../idle")(page);
    check("settled page: no further DOM changes (no update loop)", idle === 0, `${idle} mutations in 2 s`);

    // Selected SteamDB currency is not your region: only your region's labelled row converts.
    await page.evaluate(() => {
      document.querySelector('#js-currency-selector [data-cc="ar"]').className = "btn btn-outline";
      document.querySelector('#js-currency-selector [data-cc="us"]').className = "btn btn-primary";
    });
    await sleep(500);
    check("page shown in U.S. Dollar: summary/list not converted", (await badges(page, "#summary")).length === 0 && (await badges(page, "#packages")).length === 0);
    check("page shown in U.S. Dollar: your region's row still converted", (await badges(page, "#row-mine")).length === 2);
    await page.evaluate(() => {
      document.querySelector('#js-currency-selector [data-cc="us"]').className = "btn btn-outline";
      document.querySelector('#js-currency-selector [data-cc="ar"]').className = "btn btn-primary";
    });
    await sleep(500);

    await patchSettings(h, { display: "converted" });
    await sleep(500);
    check("'estimate only': SteamDB text swapped, no badge", (await cellText(page, "#row-mine td:nth-child(2)")) === "XTS 709" && (await badges(page, "#row-mine td:nth-child(2)")).length === 0, await cellText(page, "#row-mine td:nth-child(2)"));
    const mixedTitle = await page.$eval("#row-mine td:last-child", (e) => e.getAttribute("title"));
    check("'estimate only': SteamDB's date kept in tooltip", mixedTitle.startsWith("18 June 2026\n\n≈ XTS"));
    await patchSettings(h, { display: "both" });
    await sleep(500);
    const idleConverted = await require("../idle")(page);
    check("'estimate only' settled: no update loop", idleConverted === 0, `${idleConverted} mutations in 2 s`);
    check("back to 'both': original text and title restored", (await cellText(page, "#row-mine td:nth-child(2)")) === "$13.50" && (await page.$eval("#row-mine td:last-child", (e) => e.getAttribute("title"))) === "18 June 2026");
    check("no duplicate badges after mode changes", (await badges(page, "#row-mine")).length === 2);

    await patchSettings(h, { steamdbRegion: "USD" });
    await sleep(500);
    check("region switched to U.S. Dollar: U.S. row converted, the previous region not", (await badges(page, "#row-us")).length === 2 && (await badges(page, "#row-mine")).length === 0);
    check("…and the page no longer matches the region: summary untouched", (await badges(page, "#summary")).length === 0);
    await patchSettings(h, { steamdbRegion: "USD-LATAM" });

    await patchSettings(h, { sites: { steamStore: true, steamCommunity: true, steamdb: false } });
    await sleep(500);
    check("SteamDB switched off: all estimates removed", (await page.$$(".segc-est")).length === 0);
    await patchSettings(h, { sites: { steamStore: true, steamCommunity: true, steamdb: true } });
    await sleep(500);
    check("SteamDB switched on again", (await page.$$(".segc-est")).length > 0);

    await patchSettings(h, { rounding: "exact" });
    await sleep(500);
    check("rounding off on SteamDB: exact amount", JSON.stringify(await badges(page, "#row-mine td:nth-child(2)")) === '["≈ XTS 708.75"]', JSON.stringify(await badges(page, "#row-mine td:nth-child(2)")));
    await patchSettings(h, { rounding: "auto", display: "converted" });
    await sleep(500);
    check("'Show XTS only' + rounding: whole amount in the cell", (await cellText(page, "#row-mine td:nth-child(2)")) === "XTS 709", await cellText(page, "#row-mine td:nth-child(2)"));
    await patchSettings(h, { display: "both" });
    await sleep(500);

    await patchSettings(h, { commissionPct: 0 });
    await sleep(500);
    check("commission 0% applies on SteamDB too", JSON.stringify(await badges(page, "#row-mine td:nth-child(2)")) === '["≈ XTS 675"]');
    await patchSettings(h, { commissionPct: 5 });
    await page.close();

    // Sales page
    const sales = await server.open(h.browser, SALES_URL, { file: "steamdb-sales.html" });
    await sleep(800);
    const priceBadges = await sales.$$eval("#sales tbody td:nth-child(4) .segc-est", (els) => els.map((e) => e.textContent.replace(/\u00a0/g, " ")));
    check("sales: price column converted", JSON.stringify(priceBadges) === '["≈ XTS 210","≈ XTS 158"]', JSON.stringify(priceBadges));
    check("sales: rating % and discount % untouched", (await sales.$$("#sales td:nth-child(3) .segc-est, #sales td:nth-child(5) .segc-est")).length === 0);
    const lows = await sales.$$eval(".cat-red-low .segc-est", (els) => els.map((e) => e.textContent.replace(/\u00a0/g, " ")));
    check("sales: all-time / 2-year lows marked historical", JSON.stringify(lows) === '["≈ XTS 53*","≈ XTS 105*"]', JSON.stringify(lows));
    // Original + estimate: two-line rows get extra padding. "Show XTS only": a single
    // amount in the cell's own style, and the row keeps SteamDB's own height.
    const styleOf = () =>
      sales.$eval("#sale-1 td:nth-child(4)", (td) => {
        const cs = getComputedStyle(td);
        return { pad: parseFloat(cs.paddingTop), font: cs.fontFamily + cs.fontSize + cs.fontWeight + cs.color + cs.backgroundColor };
      });
    const before = await styleOf();
    await patchSettings(h, { display: "converted" });
    await sleep(500);
    const only = await styleOf();
    const cell = await sales.$eval("#sale-1 td:nth-child(4)", (td) => ({ text: td.textContent.trim().replace(/\s/g, " "), badges: td.querySelectorAll(".segc-est").length }));
    check("'Show XTS only': price cell has one amount, no badge", cell.text === "XTS 210" && cell.badges === 0, JSON.stringify(cell));
    check("'Show XTS only': cell keeps SteamDB's font, colour and background", only.font === before.font);
    check("original + estimate: two-line rows get more padding", before.pad > only.pad, `${before.pad}px vs ${only.pad}px`);
    await patchSettings(h, { display: "both" });
    await sleep(500);

    // DataTables-style redraw: a row is replaced.
    await sales.evaluate(() => {
      const tbody = document.querySelector("#sales tbody");
      const row = tbody.rows[0].cloneNode(true);
      row.querySelectorAll(".segc-est").forEach((b) => b.remove());
      row.id = "sale-3";
      row.children[3].setAttribute("data-sort", "1000");
      row.children[3].textContent = "$10.00";
      tbody.replaceChild(row, tbody.rows[1]);
    });
    await sleep(600);
    const after = await sales.$$eval("#sales tbody td:nth-child(4) .segc-est", (els) => els.map((e) => e.textContent.replace(/\u00a0/g, " ")));
    check("sales: redrawn rows converted, no duplicates", JSON.stringify(after) === '["≈ XTS 210","≈ XTS 525"]', JSON.stringify(after));
    await sales.close();
  },
};
