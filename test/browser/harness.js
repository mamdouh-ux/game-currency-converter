// Launches the user's installed Chrome (or Brave) with this extension loaded, using a
// throwaway profile. Nothing is installed into the user's own browser profile.
const path = require("node:path");
const fs = require("node:fs");
const os = require("node:os");
const puppeteer = require("puppeteer-core");

const ROOT = path.resolve(__dirname, "../..");
const BROWSERS = {
  chrome: [
    "C:/Program Files/Google/Chrome/Application/chrome.exe",
    "C:/Program Files (x86)/Google/Chrome/Application/chrome.exe",
    path.join(os.homedir(), "AppData/Local/Google/Chrome/Application/chrome.exe"),
  ],
  brave: [
    "C:/Program Files/BraveSoftware/Brave-Browser/Application/brave.exe",
    path.join(os.homedir(), "AppData/Local/BraveSoftware/Brave-Browser/Application/brave.exe"),
  ],
};

function findBrowser(name) {
  const found = (BROWSERS[name] || []).find((p) => fs.existsSync(p));
  if (!found) throw new Error(`${name} not found`);
  return found;
}

async function launch({ browser = "chrome", headless = true, extensionPath = ROOT, extraExtensions = [] } = {}) {
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), "segc-test-"));
  const b = await puppeteer.launch({
    executablePath: findBrowser(browser),
    headless,
    pipe: true,
    enableExtensions: [extensionPath, ...extraExtensions],
    userDataDir,
    args: ["--no-first-run", "--no-default-browser-check", "--lang=en-US", "--window-size=1400,1000"],
    defaultViewport: { width: 1400, height: 1000 },
  });
  const swTarget = await b.waitForTarget(
    (t) => t.type() === "service_worker" && t.url().endsWith("/src/background.js"),
    { timeout: 15000 }
  );
  const worker = await swTarget.worker();
  const extensionId = new URL(swTarget.url()).host;
  const close = async () => {
    await b.close();
    fs.rmSync(userDataDir, { recursive: true, force: true });
  };
  return { browser: b, worker, extensionId, close };
}

module.exports = { launch, ROOT };
