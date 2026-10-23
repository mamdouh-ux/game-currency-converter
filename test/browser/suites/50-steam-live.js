// Live Steam pages (run with --live). Checks every converted price against its own
// original text using the pinned test rate (50) and 5% commission, rounded up to whole pounds.
const path = require("node:path");
const { parseAmount } = require("../../../src/core/money.js");

const PAGES = [
  { name: "game page", url: "https://store.steampowered.com/app/1091500/", shot: "#game_area_purchase" },
  { name: "search results", url: "https://store.steampowered.com/search/?term=witcher", shot: "#search_resultsRows > a:nth-child(-n+3)", clip: true },
  { name: "specials", url: "https://store.steampowered.com/specials", shot: null, scroll: true },
  { name: "bundle page", url: "https://store.steampowered.com/bundle/2965/", shot: ".game_area_purchase_game" },
  // The Community Market rate-limits automated visits; it is covered by the fixture suite.
];

module.exports = {
  name: "Steam live pages",
  live: true,
  async run({ h, check, sleep, OUT, browserName }) {
    await h.browser.setCookie(
      { name: "birthtime", value: "0", domain: "store.steampowered.com" },
      { name: "lastagecheckage", value: "1-0-1990", domain: "store.steampowered.com" },
      { name: "wants_mature_content", value: "1", domain: "store.steampowered.com" }
    );
    for (const p of PAGES) {
      const page = await h.browser.newPage();
      const errors = [];
      page.on("pageerror", (e) => errors.push(e.message));
      try {
        await page.goto(p.url, { waitUntil: "domcontentloaded", timeout: 60000 });
      } catch (e) {
        check(`${p.name}: loads`, false, e.message);
        await page.close();
        continue;
      }
      // Steam renders much of the page late (React); scroll gradually until prices settle.
      let last = -1;
      for (let i = 0; i < 25; i++) {
        await page.evaluate((y) => window.scrollTo(0, y), i * 400).catch(() => {});
        await sleep(1000);
        const n = await page.$$eval("[data-segc-orig]", (els) => els.length).catch(() => 0);
        if (n > 0 && n === last) break;
        last = n;
      }
      const items = await page.$$eval("[data-segc-orig]", (els) =>
        els.map((e) => ({ orig: e.dataset.segcOrig.trim(), shown: e.firstChild?.textContent?.trim() || "", sel: e.className }))
      );
      const converted = items.filter((i) => i.shown.includes("≈"));
      const pricesOnPage = await page.evaluate(() => (document.body.innerText.match(/\$\s?\d+\.\d\d/g) || []).length).catch(() => 0);
      if (!items.length && !pricesOnPage) {
        console.log(`SKIP  ${p.name}: Steam rendered no prices this time (not caused by the extension)`);
        await page.close();
        continue;
      }
      const bad = converted.filter((i) => {
        const amount = parseAmount(i.orig);
        const m = i.shown.match(/≈ XTS\s([\d,]+(?:\.\d\d)?)/);
        if (amount === null || !m) return true;
        const value = Number(m[1].replace(/,/g, ""));
        // Wallet/market values have no commission; everything else has 5%.
        const up = (x) => (x >= 1 ? Math.ceil(x - 1e-7) : Math.ceil(x * 100 - 1e-7) / 100);
        return ![amount * 50 * 1.05, amount * 50].some((exp) => up(exp) === value);
      });
      const doubled = items.filter((i) => (i.shown.match(/≈/g) || []).length > 1);
      check(`${p.name}: prices converted`, converted.length > 0, `${converted.length} of ${items.length} price elements, e.g. ${converted.slice(0, 2).map((c) => c.shown).join(" | ")}`);
      check(`${p.name}: every value matches its original`, bad.length === 0, bad.slice(0, 3).map((b) => `${b.orig} → ${b.shown}`).join(" | "));
      check(`${p.name}: nothing converted twice`, doubled.length === 0, doubled.slice(0, 2).map((d) => d.shown).join(" | "));
      check(`${p.name}: no page errors from the extension`, !errors.some((e) => /segc|Game Currency Converter/i.test(e)), errors.slice(0, 2).join(" | "));
      const file = path.join(OUT, `live-${browserName}-${p.name.replace(/\W+/g, "-")}.png`);
      const els = p.shot ? await page.$$(p.shot) : [];
      if (p.clip && els.length) {
        // Screenshot the union of the first few matching rows.
        await page.evaluate(() => window.scrollTo(0, 0));
        await sleep(300);
        const boxes = (await Promise.all(els.map((e) => e.boundingBox()))).filter(Boolean);
        const x = Math.min(...boxes.map((b) => b.x)), y = Math.min(...boxes.map((b) => b.y));
        const w = Math.max(...boxes.map((b) => b.x + b.width)) - x, ht = Math.max(...boxes.map((b) => b.y + b.height)) - y;
        await page.screenshot({ path: file, clip: { x, y, width: w, height: ht }, captureBeyondViewport: true });
      } else if (els[0]) await els[0].screenshot({ path: file }).catch(() => page.screenshot({ path: file }));
      else await page.screenshot({ path: file });
      await page.close();
    }
  },
};
