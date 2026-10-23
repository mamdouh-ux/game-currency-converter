// Steam store behaviour on a synthetic page with fixed rates (1 USD = 50 XTS).
const URL = "https://store.steampowered.com/app/999999/Fixture/";

// Estimates use non-breaking spaces ("XTS\u00a0525.00"); compare with normal spaces.
const text = (page, sel) => page.$eval(sel, (e) => e.firstChild.textContent.trim().replace(/\u00a0/g, " ")).catch(() => null);
const fullText = (page, sel) => page.$eval(sel, (e) => e.textContent.trim().replace(/\u00a0/g, " ")).catch(() => null);

module.exports = {
  name: "Steam store (fixture)",
  async run({ h, server, check, sleep, patchSettings, setStorage, TEST_TABLE }) {
    const page = await server.open(h.browser, URL, { file: "steam-store.html" });
    await sleep(2000);

    const { detected } = await h.worker.evaluate(() => chrome.storage.local.get("detected"));
    check("detects Argentina / USD / LATAM region", detected?.country === "AR" && detected?.currency === "USD" && detected?.region === "USD-LATAM", JSON.stringify(detected));

    check("game price: USD × 50 × 1.05, original kept", (await text(page, "#base .game_purchase_price")) === "$10.00 ≈ XTS 525", await text(page, "#base .game_purchase_price"));
    check("sale original price converted", (await text(page, ".discount_original_price")) === "$20.00 ≈ XTS 1,050", await text(page, ".discount_original_price"));
    check("Steam re-render of a sale price is converted once", (await text(page, ".discount_final_price")) === "$7.00 ≈ XTS 368", await text(page, ".discount_final_price"));
    check("price added later is converted", (await text(page, "#late-price")) === "$1.00 ≈ XTS 53", await text(page, "#late-price"));
    check("price with an unknown class name converted, incl. in-place update", (await text(page, "#unknown-class")) === "$8.00 ≈ XTS 420", await text(page, "#unknown-class"));
    check("late React-style price with unknown class converted", (await text(page, "#late-react")) === "$2.00 ≈ XTS 105", await text(page, "#late-react"));
    check("dollar amount inside a sentence untouched", (await fullText(page, "#sentence")) === "Save $5.00 when you buy the bundle.");
    check("price in another currency untouched", (await fullText(page, "#other-currency")) === "9,00€");
    check("other dollar currencies (Mex$, R$) untouched", (await fullText(page, "#mex-dollar")) === "Mex$ 99.99" && (await fullText(page, "#real-dollar")) === "R$ 59,97");
    check("text field untouched", (await page.$eval("#textarea", (e) => e.value)) === "$3.00");
    check("discount percentage untouched", (await fullText(page, ".discount_pct")) === "-70%");
    check("'Free To Play' untouched", (await text(page, "#free .game_purchase_price")) === "Free To Play");
    check("cart total with thousands separator (upstream #21)", (await text(page, "#cart_estimated_total")) === "$1,000.00 ≈ XTS 52,500", await text(page, "#cart_estimated_total"));
    check("wallet balance: no bank commission", (await text(page, "#header_wallet_balance")) === "$3.00 ≈ XTS 150", await text(page, "#header_wallet_balance"));
    check("market price: no bank commission", (await text(page, "#market .normal_price")) === "$2.00 USD ≈ XTS 100", await text(page, "#market .normal_price"));
    check("Augmented Steam regional price (other region) untouched", (await fullText(page, ".es_regional_price")) === "₺ 99,99 (TR)");
    const title = await page.$eval("#base .game_purchase_price", (e) => e.title);
    check("tooltip explains rate, commission and estimate", /× 50\.0000 \+ 5% bank commission/.test(title) && /Test rates/.test(title) && /Estimate only/.test(title) && /Original: \$10\.00/.test(title), title.replace(/\n/g, " | "));
    const idle = await require("../idle")(page);
    check("settled page: no further DOM changes (no update loop)", idle === 0, `${idle} mutations in 2 s`);
    check("third-party prices untouched by default", (await page.$$(".segc-tp")).length === 0);

    // Rounding up to whole pounds (default on): 367.50 -> 368, exact 525 stays 525.
    const saleTitle = await page.$eval(".discount_final_price", (e) => e.title);
    check("rounded estimate: tooltip keeps the exact value", /≈ XTS 367\.50 = /.test(saleTitle) && /Shown rounded up: XTS.368/.test(saleTitle), saleTitle.split("\n").slice(0, 2).join(" | "));
    check("exact whole amount: no rounding note", !/Shown rounded up/.test(title));
    await patchSettings(h, { rounding: "exact" });
    await sleep(400);
    check("rounding off: two decimals again", (await text(page, ".discount_final_price")) === "$7.00 ≈ XTS 367.50" && (await text(page, "#base .game_purchase_price")) === "$10.00 ≈ XTS 525.00", await text(page, ".discount_final_price"));
    await patchSettings(h, { rounding: "auto" });
    await sleep(400);
    check("rounding back on", (await text(page, ".discount_final_price")) === "$7.00 ≈ XTS 368");

    // Settings changes re-render from the original text: no compounding.
    await patchSettings(h, { commissionPct: 0 });
    await sleep(400);
    check("commission 0% → plain market rate", (await text(page, "#base .game_purchase_price")) === "$10.00 ≈ XTS 500", await text(page, "#base .game_purchase_price"));
    await patchSettings(h, { commissionPct: 5 });
    await patchSettings(h, { commissionPct: 10 });
    await patchSettings(h, { commissionPct: 5 });
    await sleep(400);
    check("repeated changes never compound the fee", (await text(page, "#base .game_purchase_price")) === "$10.00 ≈ XTS 525", await text(page, "#base .game_purchase_price"));

    await patchSettings(h, { display: "converted" });
    await sleep(400);
    check("'estimate only' display", (await text(page, "#base .game_purchase_price")) === "XTS 525", await text(page, "#base .game_purchase_price"));
    await patchSettings(h, { display: "both" });

    await patchSettings(h, { manualRate: { enabled: true, from: "USD", to: "XTS", value: 60 } });
    await sleep(400);
    check("manual rate 60 used for USD→XTS", (await text(page, "#base .game_purchase_price")) === "$10.00 ≈ XTS 630", await text(page, "#base .game_purchase_price"));
    await patchSettings(h, { manualRate: { enabled: false, from: "USD", to: "XTS", value: 60 } });

    await patchSettings(h, { enabled: false });
    await sleep(400);
    check("turning off restores original text", (await text(page, "#base .game_purchase_price")) === "$10.00" && (await text(page, "#cart_estimated_total")) === "$1,000.00");
    const titleOff = await page.$eval("#base .game_purchase_price", (e) => e.getAttribute("title"));
    check("turning off removes the tooltip", titleOff === null, String(titleOff));
    await patchSettings(h, { enabled: true });
    await sleep(400);
    check("turning back on converts again", (await text(page, "#base .game_purchase_price")) === "$10.00 ≈ XTS 525");

    // Keyboard shortcut path: the background command toggles settings.enabled.
    await patchSettings(h, { targetCurrency: "EUR" });
    await sleep(400);
    check("other target currencies (USD→EUR): automatic rounding keeps euro cents", (await text(page, "#base .game_purchase_price")) === "$10.00 ≈ 9,45€", await text(page, "#base .game_purchase_price"));
    await patchSettings(h, { targetCurrency: "XTS" });

    // Third-party labels (opt-in).
    await patchSettings(h, { thirdParty: true });
    await sleep(700);
    const sdb = await page.$eval("#sdb-ext .steamdb_prices_top", (e) => ({ b: e.querySelector("b").firstChild.textContent, label: e.querySelector(".segc-tp")?.textContent.replace(/\u00a0/g, " "), title: e.querySelector(".segc-tp")?.title }));
    check("SteamDB extension price: label added, their text untouched", sdb.b === "$4.00" && sdb.label === "≈ XTS 210*", JSON.stringify({ b: sdb.b, label: sdb.label }));
    check("historical price labelled as today's rate", /TODAY's rate/.test(sdb.title || ""));
    check("discount '-80%' in SteamDB box not converted", (await page.$$eval("#sdb-ext .segc-tp", (l) => l.length)) === 1);
    const itad = await page.$$eval("#itad .itad-pricing__price", (els) => els.map((e) => [e.firstChild.textContent, e.querySelector(".segc-tp")?.textContent.replace(/\u00a0/g, " ") || null]));
    check("Augmented Steam lowest price labelled", itad[0][0] === "$8.00" && itad[0][1] === "≈ XTS 420", JSON.stringify(itad[0]));
    check("Augmented Steam historical low labelled with *", itad[1][1] === "≈ XTS 105*", JSON.stringify(itad[1]));
    check("price in a different currency (€) is skipped", itad[2][1] === null, JSON.stringify(itad[2]));
    await page.evaluate(() => (document.querySelector("#sdb-ext .steamdb_prices_top").innerHTML = "SteamDB lowest recorded price is <b>$5.00</b>"));
    await sleep(700);
    const sdb2 = await page.$$eval("#sdb-ext .segc-tp", (l) => l.map((x) => x.textContent.replace(/\u00a0/g, " ")));
    check("third-party re-render: one fresh label, no duplicates", sdb2.length === 1 && sdb2[0] === "≈ XTS 263*", JSON.stringify(sdb2));
    await patchSettings(h, { thirdParty: false });
    await sleep(700);
    await patchSettings(h, { thirdParty: true });
    await sleep(700);
    const idleTp = await require("../idle")(page);
    check("third-party labels settled: no update loop", idleTp === 0, `${idleTp} mutations in 2 s`);
    await patchSettings(h, { thirdParty: false });
    await sleep(700);
    check("turning third-party off removes labels", (await page.$$(".segc-tp")).length === 0);

    // Missing / expired data: never show made-up numbers.
    const now = Date.now();
    await setStorage(h, { rateTable: { ...TEST_TABLE(now), providerUpdatedAt: now - 40 * 86400e3 } });
    await sleep(500);
    check("expired rates: prices left unchanged", (await text(page, "#base .game_purchase_price")) === "$10.00", await text(page, "#base .game_purchase_price"));
    await setStorage(h, { rateTable: { ...TEST_TABLE(now), providerUpdatedAt: now - 5 * 86400e3 } });
    await sleep(500);
    const staleTitle = await page.$eval("#base .game_purchase_price", (e) => e.title);
    check("stale rates: converted but flagged in tooltip", (await text(page, "#base .game_purchase_price")) === "$10.00 ≈ XTS 525" && /STALE/.test(staleTitle));
    await setStorage(h, { rateTable: { ...TEST_TABLE(now), rates: { USD: 1, EUR: 0.9 } } });
    await sleep(500);
    check("no XTS rate: prices left unchanged (no silent rate of 1)", (await text(page, "#base .game_purchase_price")) === "$10.00", await text(page, "#base .game_purchase_price"));
    await setStorage(h, { rateTable: TEST_TABLE(now) });
    await page.close();
  },
};
