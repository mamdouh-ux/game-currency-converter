// Optional: runs against real GG.deals pages saved locally with Ctrl+S
// ("Webpage, Single File"). Point SEGC_GGDEALS_SAMPLES at the folder; skipped when not set.
// The saved pages are not part of the repository (they are GG.deals' content).
const fs = require("node:fs");
const path = require("node:path");
const { mhtmlToHtml } = require("./30-steamdb-saved-pages");
const countIdle = require("../idle");

module.exports = {
  name: "GG.deals saved pages (local only)",
  async run({ h, server, check, sleep, getStorage, OUT, TEST_TABLE, setStorage, patchSettings }) {
    const dir = process.env.SEGC_GGDEALS_SAMPLES;
    if (!dir || !fs.existsSync(dir)) {
      console.log("  (skipped: set SEGC_GGDEALS_SAMPLES to a folder of saved GG.deals .mhtml pages)");
      return;
    }
    // Rates for the currencies GG.deals regions use (synthetic; checks use the same numbers).
    const now = Date.now();
    const table = TEST_TABLE(now);
    table.rates.BRL = 5;
    await setStorage(h, { rateTable: table });
    const { detected } = await getStorage(h, ["detected"]);
    const country = detected?.country || "AR";
    // "Your Steam price" lookups are answered from the session cache: no request to Steam.
    await h.worker.evaluate(
      (country) =>
        chrome.storage.session.set({
          [`steamPrice:1091500:${country}`]: { at: Date.now(), value: { currency: "USD", initial: 44.99, final: 13.49, discountPercent: 70 } },
          [`steamPrice:2138330:${country}`]: { at: Date.now(), value: { currency: "USD", initial: 29.99, final: 17.99, discountPercent: 40 } },
          [`steamPrice:2096600:${country}`]: { at: Date.now(), value: { unavailable: true } },
        }),
      country
    );

    for (const f of fs.readdirSync(dir).filter((x) => x.endsWith(".mhtml"))) {
      const { url, html, resources } = mhtmlToHtml(path.join(dir, f));
      const page = await server.open(h.browser, url, { html: html.replace(/<script\b[\s\S]*?<\/script>/gi, ""), resources });
      await sleep(1500);
      const r = await page.evaluate(() => {
        const items = [...document.querySelectorAll("[data-segc-orig]")].map((e) => ({
          orig: e.dataset.segcOrig.trim(),
          shown: e.textContent.replace(/\u00a0/g, " ").trim(),
          cls: e.className,
          // Past lows; a "currently active" low is still a current offer.
          hist: !!(e.closest("#game-header-historical-low-prices") || (e.closest(".game-lowest-price-row") && !e.closest(".game-lowest-price-row").querySelector(".game-lowest-price-col.active"))),
        }));
        const flag = document.querySelector(".settings-menu-select-action-value .flag-regular-icon")?.className || "";
        const fees = [...document.querySelectorAll(".label-fee")].map((e) => e.textContent.trim());
        const own = [...document.querySelectorAll(".segc-steam-own")].map((e) => e.textContent.replace(/\u00a0/g, " ").trim());
        // Price elements still showing a bare price (possibly missed).
        const missed = [...document.querySelectorAll(".price, .base-price, .price-inner")]
          .filter((e) => e.dataset.segcOrig === undefined)
          .map((e) => [...e.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent).join("").trim())
          .filter((t) => /\d/.test(t));
        return { items, flag, fees, own, missed };
      });
      const converted = r.items.filter((i) => i.shown.includes("≈"));
      const region = (r.flag.match(/flag-regular-icon-([a-z]+)/) || [])[1];
      console.log(`   ${f}: region ${region}, ${converted.length} converted. e.g. ${converted.slice(0, 3).map((c) => c.shown).join(" | ")}`);
      if (r.own.length) console.log(`   ${f}: ${r.own.join(" | ")}`);

      // Expected value: amount → USD → XTS (50 per USD) × 1.05, rounded up to whole XTS.
      const perUsd = { us: 1, br: 5 }[region];
      if (perUsd) {
        const up = (x) => (x >= 1 ? Math.ceil(x - 1e-7) : Math.ceil(x * 100 - 1e-7) / 100);
        const wrong = converted.filter((c) => {
          const n = c.orig.replace(/[^\d.,]/g, "");
          const amount = region === "br" ? Number(n.replace(/\./g, "").replace(",", ".")) : Number(n.replace(/,/g, ""));
          const m = c.shown.match(/≈ (-?)XTS\s([\d,]+(?:\.\d\d)?)(\*?)/);
          return !m || up((amount / perUsd) * 50 * 1.05) !== Number(m[2].replace(/,/g, "")) || (m[3] === "*") !== c.hist;
        });
        check(`${f}: every estimate = its price at the test rate, past lows marked *`, wrong.length === 0, wrong.slice(0, 3).map((w) => `${w.orig} → ${w.shown}`).join(" | "));
      }
      check(`${f}: no price element left unconverted`, r.missed.length === 0, r.missed.slice(0, 4).join(" | "));
      check(`${f}: fee labels untouched`, r.fees.every((t) => !t.includes("≈")));
      if (f === "game.mhtml") {
        check(`${f}: your own Steam price shown under GG.deals' Steam offer`, r.own.length > 0 && r.own.every((t) => t.startsWith("Your Steam (") && t.endsWith("): $13.49 (−70%) ≈ XTS 709")), r.own.join(" | ") || "none");
      }
      if (f === "dlc.mhtml") check(`${f}: no Steam line when your price equals GG.deals' Steam price`, r.own.length === 0, r.own.join(" | "));
      if (f === "game-sale.mhtml") check(`${f}: no Steam line when Steam has no price for your region`, r.own.length === 0, r.own.join(" | "));
      const idle = await countIdle(page, 1500);
      check(`${f}: no update loop`, idle === 0, `${idle} mutations`);
      await page.screenshot({ path: path.join(OUT, `ggdeals-saved-${f.replace(/\W+/g, "-")}.png`) });
      await page.close();
    }
  },
};
