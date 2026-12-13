// Optional: runs against real GOG pages saved locally with Ctrl+S ("Webpage, Single File").
// Point SEGC_GOG_SAMPLES at the folder; skipped when not set.
// The saved pages are not part of the repository (they are GOG's content).
const fs = require("node:fs");
const path = require("node:path");
const { mhtmlToHtml } = require("./30-steamdb-saved-pages");
const countIdle = require("../idle");

const PRICES = "price-value .base-value, price-value .final-value, ._price:not(.menu-v3__dropdown-item-count)";

module.exports = {
  name: "GOG saved pages (local only)",
  async run({ h, server, check, sleep, OUT }) {
    const dir = process.env.SEGC_GOG_SAMPLES;
    if (!dir || !fs.existsSync(dir)) {
      console.log("  (skipped: set SEGC_GOG_SAMPLES to a folder of saved GOG .mhtml pages)");
      return;
    }
    for (const f of fs.readdirSync(dir).filter((x) => x.endsWith(".mhtml"))) {
      const { url, html, resources } = mhtmlToHtml(path.join(dir, f));
      const page = await server.open(h.browser, url, { html: html.replace(/<script\b[\s\S]*?<\/script>/gi, ""), resources });
      await sleep(1500);
      const r = await page.evaluate((PRICES) => {
        const clean = (s) => (s || "").replace(/\u00a0/g, " ").trim();
        const items = [...document.querySelectorAll(PRICES)].map((e) => ({
          orig: clean(e.dataset.segcOrig ?? e.textContent),
          shown: clean(e.textContent),
          title: clean(e.getAttribute("title")),
          past: e.matches(".product-actions__lowest-price-value"),
          badge: e.matches(".product-actions-price__final-amount") ? clean(e.closest(".product-actions-price")?.parentElement.querySelector(":scope > .segc-gog-buy")?.textContent) : null,
        }));
        return { items, currency: document.getElementById("footer-v3-currency-select")?.value || null };
      }, PRICES);
      const priced = r.items.filter((i) => /[1-9]/.test(i.orig));
      const handled = priced.filter((i) => i.title.includes("GOG price:"));
      const missed = priced.filter((i) => !i.title.includes("GOG price:"));
      console.log(`   ${f}: currency ${r.currency}, ${handled.length} of ${priced.length} prices converted. e.g. ${handled.slice(0, 3).map((c) => c.badge || c.shown).join(" | ")}`);
      check(`${f}: page currency read`, !!r.currency, r.currency);
      check(`${f}: no price left unconverted`, missed.length === 0, missed.slice(0, 4).map((m) => m.orig).join(" | "));

      // Expected value: USD amount → XTS (50 per USD) × 1.05, rounded up to whole XTS.
      if (r.currency === "USD") {
        const wrong = handled.filter((c) => {
          const est = (c.badge || c.shown).match(/(?:≈ )?XTS ([\d,]+)(\*?)$/) || ((c.title.match(/Shown rounded up: XTS ([\d,]+)/) || c.title.match(/^≈ XTS ([\d,]+)(?:\.00)? /)) && [null, (c.title.match(/Shown rounded up: XTS ([\d,]+)/) || c.title.match(/^≈ XTS ([\d,]+)(?:\.00)? /))[1], c.past ? "*" : ""]);
          const amount = Number((c.title.match(/GOG price: [^\d]*([\d,.]+)/) || [])[1]?.replace(/,/g, ""));
          return !est || Math.ceil(amount * 52.5 - 1e-7) !== Number(est[1].replace(/,/g, "")) || (est[2] === "*") !== c.past;
        });
        check(`${f}: every estimate = its price at the test rate, past prices marked *`, wrong.length === 0, wrong.slice(0, 3).map((w) => `${w.orig} → ${w.badge || w.shown}`).join(" | "));
      }
      const idle = await countIdle(page, 1500);
      check(`${f}: no update loop`, idle === 0, `${idle} mutations`);
      await page.screenshot({ path: path.join(OUT, `gog-saved-${f.replace(/\W+/g, "-")}.png`) });
      await page.close();
    }
  },
};
