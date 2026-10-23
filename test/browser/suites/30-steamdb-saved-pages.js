// Optional: runs against real SteamDB pages saved locally with Ctrl+S ("Webpage, Single File").
// Point SEGC_STEAMDB_SAMPLES at a folder of .mhtml files; skipped when it is not set.
// The saved pages are not part of the repository (they are SteamDB's content).
const fs = require("node:fs");
const path = require("node:path");

function mhtmlToHtml(file) {
  // Minimal MHTML reader: the page HTML plus its saved stylesheets and images.
  const raw = fs.readFileSync(file, "latin1");
  const location = (raw.match(/^Snapshot-Content-Location:\s*(\S+)/m) || [])[1];
  const boundary = (raw.match(/boundary="([^"]+)"/) || [])[1];
  let html = "";
  const resources = {};
  for (const part of raw.split(`--${boundary}`)) {
    const split = part.search(/\r?\n\r?\n/);
    if (split < 0) continue;
    const headers = part.slice(0, split);
    let body = part.slice(split).replace(/^\r?\n\r?\n/, "");
    const type = (headers.match(/Content-Type:\s*([^\s;]+)/i) || [])[1];
    const loc = (headers.match(/Content-Location:\s*(\S+)/i) || [])[1];
    let buf;
    if (/quoted-printable/i.test(headers)) {
      body = body.replace(/=\r?\n/g, "").replace(/=([0-9A-F]{2})/gi, (_, h) => String.fromCharCode(parseInt(h, 16)));
      buf = Buffer.from(body, "latin1");
    } else if (/base64/i.test(headers)) buf = Buffer.from(body.replace(/\s+/g, ""), "base64");
    else buf = Buffer.from(body, "latin1");
    if (type === "text/html" && !html) html = buf.toString("utf8");
    else if (loc && type) resources[loc] = { type, body: buf };
  }
  // Stylesheets referenced as cid: cannot be fetched; inline them.
  html = html.replace(/<link[^>]*href="(cid:[^"]+)"[^>]*>/g, (tag, cid) =>
    resources[cid] ? `<style>${resources[cid].body.toString("utf8")}</style>` : tag
  );
  return { url: location, html, resources };
}

module.exports = {
  mhtmlToHtml,
  name: "SteamDB saved pages (local only)",
  async run({ h, server, check, sleep, patchSettings, OUT }) {
    const dir = process.env.SEGC_STEAMDB_SAMPLES;
    if (!dir || !fs.existsSync(dir)) {
      console.log("  (skipped: set SEGC_STEAMDB_SAMPLES to a folder of saved SteamDB .mhtml pages)");
      return;
    }
    for (const f of fs.readdirSync(dir).filter((x) => x.endsWith(".mhtml"))) {
      const { url, html, resources } = mhtmlToHtml(path.join(dir, f));
      // Use the region the page was saved with (SteamDB's selected currency) as "yours".
      const cc = (html.match(/class="btn btn-primary" data-cc="(\w+)"/) || html.match(/id="js-select-cc" data-default="(\w+)"/) || [])[1];
      const region = cc && require("../../../src/core/regions.js").regionForSteamdbCc(cc);
      if (region) await patchSettings(h, { steamdbRegion: region.id });
      // Strip SteamDB's own scripts: they cannot load offline anyway.
      const page = await server.open(h.browser, url, { html: html.replace(/<script\b[\s\S]*?<\/script>/gi, ""), resources });
      await sleep(1200);
      const report = await page.evaluate(() => {
        const badges = [...document.querySelectorAll(".segc-est")].map((b) => {
          const host = b.classList.contains("segc-est") && b.previousElementSibling?.tagName === "B" && b.parentElement.classList.contains("cat-red-low") ? b.previousElementSibling : b.parentElement;
          return { badge: b.textContent, host: (host.dataset.segcOrig || host.textContent).trim().slice(0, 40), where: host.closest("tr.table-prices-current") ? "region-row" : host.closest(".single-price-block") ? "summary" : host.closest(".cat-red-low, .cat-new-low") ? "low-label" : host.closest(".table-sales") ? "sales" : host.closest("tr.package, tr.bundle, tr.app") ? "list" : host.closest("table.table-prices") ? "OTHER-ROW" : "other" };
        });
        return { badges };
      });
      // Content-script globals are not visible to page.evaluate; read from DOM only.
      const where = report.badges.reduce((a, b) => ((a[b.where] = (a[b.where] || 0) + 1), a), {});
      check(`${f}: estimates added`, report.badges.length > 0 || /sub\(2\)/.test(f), JSON.stringify(where));
      check(`${f}: no other region's row converted`, !report.badges.some((b) => b.where === "OTHER-ROW"));
      const wrong = report.badges.filter((b) => {
        const m = b.host.match(/\$(\d[\d,]*\.\d\d)/);
        const v = Number(b.badge.replace(/[^\d.]/g, ""));
        const up = (x) => (x >= 1 ? Math.ceil(x - 1e-7) : Math.ceil(x * 100 - 1e-7) / 100);
        return !m || up(Number(m[1].replace(/,/g, "")) * 50 * 1.05) !== v;
      });
      check(`${f}: every estimate = its USD price × 50 × 1.05, rounded up`, wrong.length === 0, wrong.slice(0, 3).map((w) => `${w.host} → ${w.badge}`).join(" | "));
      console.log("   sample:", report.badges.slice(0, 4).map((b) => `[${b.where}] ${b.host} → ${b.badge}`).join("  ·  "));
      await page.screenshot({ path: path.join(OUT, `steamdb-saved-${f.replace(/\W+/g, "-")}.png`), fullPage: false });
      const table = await page.$("table.table-prices");
      if (table) await table.screenshot({ path: path.join(OUT, `steamdb-saved-${f.replace(/\W+/g, "-")}-table.png`) }).catch(() => {});
      await page.close();
    }
  },
};
