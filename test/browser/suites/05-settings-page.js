// Settings page / popup: first-run setup, currency picker, local-currency reset, switches.
module.exports = {
  name: "Settings page",
  async run({ h, check, sleep, getStorage, setStorage, patchSettings }) {
    const S = async () => (await getStorage(h, ["settings"])).settings;
    const open = async () => {
      const p = await h.browser.newPage();
      await p.goto(`chrome-extension://${h.extensionId}/src/options/options.html`);
      await sleep(500);
      return p;
    };

    // The picker lists only currencies that have a rate; give this suite a few more.
    const { rateTable } = await getStorage(h, ["rateTable"]);
    await setStorage(h, { rateTable: { ...rateTable, rates: { ...rateTable.rates, SAR: 3.75, QAR: 3.64, OMR: 0.385, AED: 3.67 } } });

    // ---- first-run setup with a "medium" guess (time zone Czechia, browser language en-US)
    await setStorage(h, {
      localDetection: { country: "CZ", currency: "CZK", confidence: "medium", reason: "time zone (browser language suggests another country)", signals: { languages: { countries: ["US"] } }, at: Date.now() },
    });
    await patchSettings(h, { targetCurrency: "CZK", targetCurrencySource: "detected", setupDone: false });
    let page = await open();
    check("setup card shown until the guess is confirmed", (await page.$eval("#setup", (e) => !e.hidden)) === true);
    const setupText = await page.$eval("#setup-text", (e) => e.textContent);
    check("setup explains the guess and its uncertainty", /Czechia/.test(setupText) && /United States/.test(setupText) && /CZK/.test(setupText), setupText);
    check("setup offers 'Keep CZK'", (await page.$eval("#setup-keep", (e) => e.textContent)) === "Keep CZK");
    await page.click("#setup-keep");
    await sleep(400);
    let s = await S();
    check("'Keep' confirms setup without changing the currency", s.setupDone === true && s.targetCurrency === "CZK");
    check("setup card hidden afterwards", (await page.$eval("#setup", (e) => e.hidden)) === true);

    // ---- searching and choosing a currency
    await page.type("#currency-search", "saudi");
    await sleep(200);
    const found = await page.$$eval("#targetCurrency option", (os) => os.map((o) => o.value));
    check("search by country name finds the currency (saudi → SAR)", found.includes("SAR") && found.length < 5, found.join(","));
    await page.click("#currency-search", { clickCount: 3 });
    await page.type("#currency-search", "riyal");
    await sleep(200);
    const riyals = await page.$$eval("#targetCurrency option", (os) => os.map((o) => o.value));
    check("search by currency name (riyal → SAR, QAR)", ["SAR", "QAR"].every((c) => riyals.includes(c)) && !riyals.includes("CZK"), riyals.join(","));
    await page.click("#currency-search", { clickCount: 3 });
    await page.type("#currency-search", "rial");
    await sleep(200);
    const rials = await page.$$eval("#targetCurrency option", (os) => os.map((o) => o.value));
    check("…and the 'rial' spelling (Omani Rial)", rials.includes("OMR"), rials.join(","));
    await page.click("#currency-search", { clickCount: 3 });
    await page.type("#currency-search", "SAR");
    await page.keyboard.press("Enter");
    await sleep(400);
    s = await S();
    check("Enter picks the first match and saves it as the user's choice", s.targetCurrency === "SAR" && s.targetCurrencySource === "user");
    check("switch label follows the currency", (await page.$eval('label[for="convertedOnly"]', (e) => e.textContent.trim())) === "Show SAR only");

    // ---- no automatic switching
    await setStorage(h, { detected: { currency: "EUR", country: "DE", region: "EUR", at: Date.now() } });
    await sleep(300);
    s = await S();
    check("visiting a store in another currency does not change the user's currency", s.targetCurrency === "SAR");

    // ---- persistence across reopening
    await page.close();
    page = await open();
    check("choice persists after reopening", (await page.$eval("#targetCurrency", (e) => e.value)) === "SAR");

    // ---- reset to the detected local currency (re-detected now, from this computer)
    const useLocal = await page.$("#use-local");
    check("'Use my local currency' offered when it differs", !!useLocal, useLocal ? await page.$eval("#use-local", (e) => e.textContent) : "missing");
    if (useLocal) {
      await page.click("#use-local");
      await sleep(500);
      const { localDetection: d } = await getStorage(h, ["localDetection"]);
      s = await S();
      const ok = d.confidence === "none" ? s.targetCurrency === "SAR" : s.targetCurrency === d.currency && s.targetCurrencySource === "detected";
      check("reset re-detects from this computer and applies it", ok, `${d.country} ${d.currency} (${d.confidence}) → ${s.targetCurrency}`);
    }

    // ---- display switch and rounding
    await patchSettings(h, { targetCurrency: "CZK", display: "both", rounding: "auto" });
    await sleep(300);
    check("'Show … only' switch off by default", (await page.$eval("#convertedOnly", (e) => e.checked)) === false);
    check("switch is announced as a switch", (await page.$eval("#convertedOnly", (e) => e.getAttribute("role"))) === "switch");
    await page.focus("#convertedOnly");
    await page.keyboard.press("Space");
    await sleep(300);
    check("keyboard (Space) toggles it", (await S()).display === "converted");
    await page.keyboard.press("Space");
    await sleep(300);
    const hint = await page.$eval("#rounding-hint", (e) => e.textContent);
    check("automatic rounding explained for CZK (whole pounds)", /whole CZK/.test(hint), hint);
    await page.select("#rounding", "exact");
    await sleep(300);
    check("rounding choice saved", (await S()).rounding === "exact");

    // ---- per-site switches, including Epic
    await page.click("#site-epic");
    await sleep(300);
    s = await S();
    check("Epic Games Store can be switched off on its own", s.sites.epic === false && s.sites.steamStore === true && s.sites.steamdb === true);
    await page.click("#site-epic");
    await sleep(300);
    check("…and on again", (await S()).sites.epic === true);
    check("GOG on by default", (await page.$eval("#site-gog", (e) => e.checked)) && (await S()).sites.gog === true);
    await page.click("#site-gog");
    await sleep(300);
    s = await S();
    check("GOG can be switched off on its own", s.sites.gog === false && s.sites.epic === true && s.sites.ggdeals === true);
    await page.click("#site-gog");
    await sleep(300);

    // ---- GG.deals switch and its "my own Steam price" option
    check("GG.deals on, with 'show my own Steam price' on by default", (await page.$eval("#site-ggdeals", (e) => e.checked)) && (await page.$eval("#ggdealsSteamPrice", (e) => e.checked)));
    await page.click("#ggdealsSteamPrice");
    await sleep(300);
    check("'show my own Steam price' can be turned off on its own", (await S()).ggdealsSteamPrice === false && (await S()).sites.ggdeals === true);
    await page.click("#ggdealsSteamPrice");
    await page.click("#site-ggdeals");
    await sleep(300);
    check("GG.deals off: its Steam-price option is disabled", (await S()).sites.ggdeals === false && (await page.$eval("#ggdealsSteamPrice", (e) => e.disabled)));
    await page.click("#site-ggdeals");
    await sleep(300);

    const branding = await page.evaluate(() => [document.title, document.querySelector("h1").textContent]);
    check("branded Game Currency Converter", branding.every((t) => t === "Game Currency Converter"), branding.join(" | "));
    await page.close();
  },
};
