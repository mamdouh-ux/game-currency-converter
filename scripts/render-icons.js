/**
 * Renders src/assets/icon.svg to the PNG sizes the manifest uses (16, 32, 48, 128),
 * using the installed Chrome via puppeteer-core. Usage: node scripts/render-icons.js
 * Also writes docs/images/icon-preview.png (all sizes, light and dark background).
 */
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const puppeteer = require("puppeteer-core");

const ROOT = path.resolve(__dirname, "..");
const SVG = fs.readFileSync(path.join(ROOT, "src/assets/icon.svg"), "utf8");
const CHROME = ["C:/Program Files/Google/Chrome/Application/chrome.exe", "/usr/bin/google-chrome", "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"].find((p) => fs.existsSync(p));

(async () => {
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), "gcc-icons-"));
  const browser = await puppeteer.launch({ executablePath: CHROME, headless: true, userDataDir });
  const page = await browser.newPage();
  for (const size of [16, 32, 48, 128]) {
    await page.setViewport({ width: size, height: size, deviceScaleFactor: 1 });
    await page.setContent(`<html><body style="margin:0;background:transparent">${SVG.replace("<svg ", `<svg width="${size}" height="${size}" `)}</body></html>`);
    const out = path.join(ROOT, "src/assets/icons", `icon${size}.png`);
    await page.screenshot({ path: out, omitBackground: true, clip: { x: 0, y: 0, width: size, height: size } });
    console.log("wrote", path.relative(ROOT, out));
  }
  // Preview sheet for review.
  const imgs = [16, 32, 48, 128].map((s) => SVG.replace("<svg ", `<svg width="${s}" height="${s}" style="margin:8px;vertical-align:middle" `)).join("");
  await page.setViewport({ width: 520, height: 300, deviceScaleFactor: 1 });
  await page.setContent(`<html><body style="margin:0;font:12px sans-serif"><div style="background:#fff;padding:8px">${imgs}</div><div style="background:#202124;padding:8px">${imgs}</div></body></html>`);
  fs.mkdirSync(path.join(ROOT, "docs/images"), { recursive: true });
  await page.screenshot({ path: path.join(ROOT, "docs/images/icon-preview.png"), clip: { x: 0, y: 0, width: 520, height: 300 } });
  await browser.close();
  fs.rmSync(userDataDir, { recursive: true, force: true });
})();
