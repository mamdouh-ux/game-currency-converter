/**
 * Detects the Steam store country and the currency Steam charges in.
 * Detection results are stored under "detected" and never overwrite the user's settings.
 */
(function (root) {
  const SEGC = root.SEGC;
  const { log } = SEGC.page;

  /* ---------- bridge to page variables (see src/utils/resourceful.js) ---------- */

  const pending = new Map();
  let bridgeReady = null;

  function startBridge() {
    if (bridgeReady) return bridgeReady;
    bridgeReady = new Promise((resolve) => {
      const timer = setTimeout(() => resolve(false), 3000);
      window.addEventListener("message", (event) => {
        if (event.source !== window || typeof event.data?.type !== "string") return;
        const { type, data } = event.data;
        if (type === "steamcc-from-page:script-loaded") {
          clearTimeout(timer);
          resolve(true);
        } else if (type === "steamcc-from-page:get-page-var" && pending.has(data?.resourceId)) {
          pending.get(data.resourceId)(data.payload);
          pending.delete(data.resourceId);
        }
      });
      const script = document.createElement("script");
      script.src = chrome.runtime.getURL("src/utils/resourceful.js");
      script.onload = () => script.remove();
      (document.head || document.documentElement).appendChild(script);
    });
    return bridgeReady;
  }

  async function getPageVariable(key) {
    if (!(await startBridge())) return null;
    const resourceId = `${key}:${Math.random().toString(36).slice(2)}`;
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        pending.delete(resourceId);
        resolve(null);
      }, 2000);
      pending.set(resourceId, (payload) => {
        clearTimeout(timer);
        try {
          resolve(JSON.parse(payload));
        } catch (_) {
          resolve(null);
        }
      });
      window.dispatchEvent(
        new CustomEvent("steamcc-to-page", {
          detail: JSON.stringify({ type: "steamcc-to-page:get-page-var", data: { resourceId, key } }),
        })
      );
    });
  }

  /* ---------- country ---------- */

  function scriptMatch(regex) {
    for (const node of document.querySelectorAll("script:not([src])")) {
      const m = node.textContent.match(regex);
      if (m) return m[1];
    }
    return null;
  }

  async function detectCountry() {
    let country = scriptMatch(/EnableSearchSuggestions\(.+?'([A-Z]{2})',/);
    if (country) return { country, via: "search script" };

    const config = document.querySelector("#webui_config, #application_config");
    if (config?.dataset?.config) {
      try {
        country = JSON.parse(config.dataset.config).COUNTRY;
      } catch (_) {}
      if (country) return { country, via: "page config" };
    }
    country =
      scriptMatch(/g_strCountryCode\s*=\s*["']([A-Z]{2})["']/) ||
      scriptMatch(/GDynamicStore\.Init\(.+?,\s*'([A-Z]{2})'/);
    if (country) return { country, via: "page script" };

    country =
      (await getPageVariable("UserConfig.country_code")) ||
      (await getPageVariable("SSR.loaderData.0.storeBrowseContext.country"));
    return { country: typeof country === "string" ? country : null, via: "page variables" };
  }

  /* ---------- currency ---------- */

  const SYMBOL_RE =
    /(?:R\$|S\$|Mex\$|CDN\$|A\$|HK\$|NT\$|CLP\$|COL\$|NZ\$|ARS\$|\$U|\$|RM|kr|Rp|€|¥|£|฿|pуб|руб|₫|₩|TL|₺|PLN|zł|₴|₹|SR|R |DH|CHF|S\/\.|₡|₪|₸|KD|QR|AED|P)/;

  function currencyFromText(text) {
    const m = String(text || "").match(SYMBOL_RE);
    if (!m) return null;
    const symbol = m[0];
    const found = BASE_CURRENCIES.find((c) =>
      Array.isArray(allCurrencies[c.abbr]) ? allCurrencies[c.abbr].includes(symbol) : c.symbol === symbol
    );
    return found?.abbr || null;
  }

  async function detectCurrency(country) {
    const meta = document.querySelector('meta[itemprop="priceCurrency"]')?.content;
    if (meta && /^[A-Z]{3}$/.test(meta)) return { currency: meta, via: "page metadata" };

    const wallet = document.querySelector("#header_wallet_balance, .responsive_menu_user_wallet a b");
    const fromWallet = wallet && currencyFromText(wallet.textContent);
    if (fromWallet) return { currency: fromWallet, via: "wallet" };

    if (country) {
      const response = await SEGC.page.sendMessage({ type: "steam-currency", country });
      if (response?.currency) return { currency: response.currency, via: "Steam price API" };
    }
    return { currency: null, via: null };
  }

  /** Detect and store; returns the stored detection (possibly the previous one). */
  async function detect() {
    const previous = SEGC.page.state.detected;
    if (window !== window.top) return previous; // iframes reuse the top page's detection
    const { country, via: countryVia } = await detectCountry();
    const { currency, via: currencyVia } = await detectCurrency(country);
    log(`country ${country} (${countryVia}), currency ${currency} (${currencyVia})`);
    if (!currency) return previous;

    const next = {
      currency,
      country: country || previous?.country || null,
      region: SEGC.regions.regionForCountry(country, currency),
      at: Date.now(),
    };
    const changed = !previous || previous.currency !== next.currency || previous.country !== next.country;
    // Avoid rewriting storage on every page load; refresh the timestamp daily.
    if (changed || Date.now() - (previous.at || 0) > 24 * 3600e3) {
      await chrome.storage.local.set({ detected: next });
      SEGC.page.state.detected = next;
    }
    return next;
  }

  SEGC.steamDetect = { detect, currencyFromText, getPageVariable };
})(globalThis);
