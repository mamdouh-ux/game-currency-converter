// Optional: runs against real Epic Games Store pages saved locally with Ctrl+S
// ("Webpage, Single File"). Point SEGC_EPIC_SAMPLES at the folder; skipped when not set.
// The saved pages are not part of the repository (they are Epic's content).
const fs = require("node:fs");
const path = require("node:path");
const { mhtmlToHtml } = require("./30-steamdb-saved-pages");
const countIdle = require("../idle");

module.exports = {
  name: "Epic Games Store saved pages (local only)",
  async run({ h, server, check, sleep, getStorage, OUT, TEST_TABLE, setStorage }) {
    const dir = process.env.SEGC_EPIC_SAMPLES;
    if (!dir || !fs.existsSync(dir)) {
      console.log("  (skipped: set SEGC_EPIC_SAMPLES to a folder of saved Epic .mhtml pages)");
      return;
    }
    for (const f of fs.readdirSync(dir).filter((x) => x.endsWith(".mhtml"))) {
      await h.worker.evaluate(() => chrome.storage.local.remove("epicCurrency"));
      const { url, html, resources } = mhtmlToHtml(path.join(dir, f));
      // Epic's own scripts can't run offline; the saved DOM already contains the prices.
      const page = await server.open(h.browser, url, { html: html.replace(/<script\b(?![^>]*application\/ld\+json)[^>]*>[\s\S]*?<\/script>/gi, ""), resources });
      await sleep(1500);
      const { epicCurrency } = await getStorage(h, ["epicCurrency"]);
      const items = await page.$$eval("[data-segc-orig]", (els) =>
        els.map((e) => ({ orig: e.dataset.segcOrig.trim(), shown: e.textContent.replace(/\u00a0/g, " ").trim(), noFee: e.dataset.segcNoFee === "1" }))
      );
      const converted = items.filter((i) => i.shown.includes("≈"));
      console.log(`   ${f}: currency ${epicCurrency?.code || "unknown"}, ${converted.length} converted. e.g. ${converted.slice(0, 3).map((c) => c.shown).join(" | ")}`);
      const noFee = items.filter((i) => i.noFee && i.shown.includes("≈")).map((i) => i.orig);
      if (noFee.length) console.log(`   ${f}: converted without commission (rewards/balance): ${noFee.join(", ")}`);
      const priceLikeLeft = await page.evaluate(() => {
        // Leaf elements that still show a bare "$" price (possibly missed).
        const out = [];
        for (const el of document.querySelectorAll("body *")) {
          if (el.childElementCount || el.dataset.segcOrig !== undefined) continue;
          const t = el.textContent.trim();
          if (/^(US)?\$\s?\d[\d,]*(\.\d\d)?$/.test(t)) out.push(t);
        }
        return out.slice(0, 5);
      });
      if (epicCurrency?.code === "USD") {
        const up = (x) => (x >= 1 ? Math.ceil(x - 1e-7) : Math.ceil(x * 100 - 1e-7) / 100);
        const wrong = converted.filter((c) => {
          const sign = /^\s*-/.test(c.orig) ? -1 : 1; // "-$66.40" (cart sale discount)
          const a = Number(c.orig.replace(/[^\d.]/g, ""));
          const m = c.shown.match(/≈ (-?)XTS\s([\d,]+(?:\.\d\d)?)/);
          return !m || (m[1] ? -1 : 1) !== sign || up(a * 50 * (c.noFee ? 1 : 1.05)) !== Number(m[2].replace(/,/g, ""));
        });
        check(`${f}: every estimate = its USD price × 50 (× 1.05 unless a reward)`, wrong.length === 0, wrong.slice(0, 3).map((w) => `${w.orig} → ${w.shown}`).join(" | "));
      }
      check(`${f}: only whole-price elements converted`, items.every((i) => /^\D{0,4}\d[\d.,\s]*\D{0,4}$/.test(i.orig)), items.filter((i) => !/^\D{0,4}\d[\d.,\s]*\D{0,4}$/.test(i.orig)).slice(0, 3).map((i) => i.orig).join(" | "));
      check(`${f}: no bare prices left unconverted (except $0.00)`, !epicCurrency?.code || priceLikeLeft.every((p) => p === "$0.00"), priceLikeLeft.join(" | "));
      const idle = await countIdle(page, 1500);
      check(`${f}: no update loop`, idle === 0, `${idle} mutations`);
      await page.screenshot({ path: path.join(OUT, `epic-saved-${f.replace(/\W+/g, "-")}.png`) });
      await page.close();
    }
  },
};
