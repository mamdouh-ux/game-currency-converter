/**
 * Serves fixture HTML *as if* it came from a real site URL (e.g. https://steamdb.info/app/1/)
 * by intercepting requests, so the extension's content scripts run on it exactly as they
 * would on the real site. No request reaches the real site.
 */
const fs = require("node:fs");
const path = require("node:path");

const FIXTURES = path.join(__dirname, "..", "fixtures");

async function serveFixtures() {
  const pages = new Set();
  return {
    /** Open `url` in a new tab, answering it with fixture `file` (or literal `html`). */
    async open(browser, url, { file, html, resources = {} }) {
      const page = await browser.newPage();
      pages.add(page);
      const body = html ?? fs.readFileSync(path.join(FIXTURES, file), "utf8");
      await page.setRequestInterception(true);
      page.on("request", (req) => {
        if (req.url() === url) {
          req.respond({ status: 200, contentType: "text/html; charset=utf-8", body });
        } else if (resources[req.url()]) {
          const r = resources[req.url()];
          req.respond({ status: 200, contentType: r.type, body: r.body });
        } else if (req.url().startsWith("data:")) {
          req.continue();
        } else {
          req.respond({ status: 404, body: "" }); // fixtures never touch the network
        }
      });
      await page.goto(url, { waitUntil: "load" });
      return page;
    },
    async close() {
      await Promise.all([...pages].map((p) => p.close().catch(() => {})));
    },
  };
}

module.exports = { serveFixtures, FIXTURES };
