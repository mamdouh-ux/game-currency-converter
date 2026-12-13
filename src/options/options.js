/* Settings page (also the toolbar popup). Saves every change immediately. */
(function () {
  const { money, rates: Rates, convert, settings: Settings, regions: Regions, localeDetect, geoData } = window.SEGC;
  const $ = (id) => document.getElementById(id);
  const currencyNames = new Intl.DisplayNames(["en"], { type: "currency" });
  const regionNames = new Intl.DisplayNames(["en"], { type: "region" });

  let settings = Settings.normalize(null);
  let store = {};

  /* ---------- names and formatting ---------- */

  const currencyName = (code) => {
    const custom = store.customCurrencies?.[code];
    if (custom) return custom.name;
    try {
      const n = currencyNames.of(code);
      return n && n !== code ? n : "";
    } catch (_) {
      return "";
    }
  };
  const countryName = (cc) => {
    try {
      return regionNames.of(cc) || cc;
    } catch (_) {
      return cc;
    }
  };
  const label = (code) => (currencyName(code) ? `${code} – ${currencyName(code)}` : code);
  const steamSpec = (c) => CURRENCY_INFORMATIONS.find((x) => x.abbr === c)?.format;
  // Steam's own format when known ("$19.99"), else the ISO code ("CZK 1,158.97").
  const fmt = (n, c) => money.formatMoney(n, c, steamSpec(c));

  // Countries per currency, so "yen", "Japan" or "krona" find the right currency.
  const countriesByCurrency = {};
  for (const [cc, cur] of Object.entries(geoData.COUNTRY_CURRENCY)) (countriesByCurrency[cur] ||= []).push(countryName(cc));

  /* ---------- select helpers ---------- */

  function option(value, text) {
    const o = document.createElement("option");
    o.value = value;
    o.textContent = text;
    return o;
  }

  function fillSelect(select, groups, selected) {
    select.replaceChildren();
    for (const [groupLabel, items] of groups) {
      if (!items.length) continue;
      const parent = groupLabel ? document.createElement("optgroup") : select;
      if (groupLabel) parent.label = groupLabel;
      items.forEach(([v, l]) => parent.appendChild(option(v, l)));
      if (groupLabel) select.appendChild(parent);
    }
    if (selected !== undefined) {
      select.value = selected;
      if (select.value !== selected && selected) {
        // Keep a saved value visible even if it is not in the current list.
        select.insertBefore(option(selected, label(selected)), select.firstChild);
        select.value = selected;
      }
    }
  }

  const steamCurrencies = [...new Set(Regions.REGIONS.map((r) => r.currency))];

  function availableCurrencies() {
    const known = Object.keys(store.rateTable?.rates || {});
    const all = new Set([...(known.length ? known : steamCurrencies), ...Object.keys(store.customCurrencies || {})]);
    return [...all].sort();
  }

  function matches(code, query) {
    if (!query) return true;
    const q = query.trim().toLowerCase();
    return (
      code.toLowerCase().includes(q) ||
      currencyName(code).toLowerCase().includes(q) ||
      (countriesByCurrency[code] || []).some((n) => n.toLowerCase().includes(q))
    );
  }

  function renderCurrencyPicker() {
    const query = $("currency-search").value;
    const all = availableCurrencies();
    const local = store.localDetection?.currency;
    const custom = Object.keys(store.customCurrencies || {});
    const popular = [...new Set([local, "USD", "EUR", "GBP"].filter(Boolean))];
    const filtered = all.filter((c) => matches(c, query));
    const groups = query
      ? [["", filtered.map((c) => [c, label(c)])]]
      : [
          ["Suggested", popular.filter((c) => all.includes(c)).map((c) => [c, label(c)])],
          ["Custom", custom.map((c) => [c, label(c)])],
          ["All currencies", all.filter((c) => !custom.includes(c)).map((c) => [c, label(c)])],
        ];
    fillSelect($("targetCurrency"), groups, query && !filtered.includes(settings.targetCurrency) ? undefined : settings.targetCurrency);
    if (query && !filtered.length) {
      $("targetCurrency").appendChild(option("", "No matching currency"));
      $("targetCurrency").value = "";
    }
  }

  /* ---------- rendering ---------- */

  function detectionText(d) {
    if (!d || !d.currency || d.confidence === "none") return null;
    const where = countryName(d.country);
    if (d.confidence === "medium") {
      const lang = (d.signals?.languages?.countries || []).map(countryName).join(", ");
      return `From your computer's time zone you seem to be in ${where}${lang ? `, although your browser language is set for ${lang}` : ""}.`;
    }
    if (d.confidence === "low") return `Your browser language suggests ${where}.`;
    return `From your computer's time zone you seem to be in ${where}.`;
  }

  function renderSetup() {
    const show = !settings.setupDone;
    $("setup").hidden = !show;
    if (!show) return;
    const d = store.localDetection;
    const text = detectionText(d);
    const cur = settings.targetCurrency;
    if (text && settings.targetCurrencySource === "detected") {
      $("setup-text").textContent = `${text} Prices will be shown in ${label(cur)}. Your Steam or Epic store currency doesn't matter: it is converted.`;
      $("setup-keep").textContent = `Keep ${cur}`;
    } else {
      $("setup-text").textContent = "We couldn't tell which country you're in, so prices are shown in US dollars for now. Pick your own currency below.";
      $("setup-keep").textContent = `Keep ${cur}`;
    }
  }

  function renderLocalHint() {
    const d = store.localDetection;
    const el = $("local-hint");
    el.replaceChildren();
    if (!settings.setupDone) return;
    if (d?.currency && d.confidence !== "none" && d.currency !== settings.targetCurrency) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "link-btn";
      btn.id = "use-local";
      btn.textContent = `Use my local currency (${d.currency})`;
      btn.addEventListener("click", resetToLocal);
      el.append(btn);
    } else if (settings.targetCurrencySource === "detected") {
      el.textContent = `Your local currency, chosen from your time zone (${countryName(d?.country)}).`;
    } else {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "link-btn";
      btn.id = "use-local";
      btn.textContent = "Detect my local currency";
      btn.addEventListener("click", resetToLocal);
      el.append(btn);
    }
  }

  function render() {
    const table = Rates.withCustomCurrencies(store.rateTable, store.customCurrencies);
    const detected = store.detected;

    $("enabled").checked = settings.enabled;
    renderSetup();
    renderCurrencyPicker();
    renderLocalHint();

    const autoLabel = detected?.currency ? `Automatic (detected ${detected.currency})` : "Automatic (visit a Steam page to detect)";
    fillSelect(
      $("sourceCurrency"),
      [
        ["", [["auto", autoLabel]]],
        ["Steam currencies", steamCurrencies.map((c) => [c, label(c)])],
      ],
      settings.sourceCurrency
    );
    const region = detected?.region ? Regions.getRegion(detected.region) : null;
    $("detected-hint").textContent = detected?.currency
      ? `Detected on Steam: ${detected.currency}${region ? ` (${region.label})` : ""}. This is your store's currency, not your preferred one.`
      : "Steam's currency is detected the next time you open a Steam page.";

    const autoRegion = region ? `Automatic (${region.label})` : "Automatic (from Steam)";
    fillSelect(
      $("steamdbRegion"),
      [
        ["", [["auto", autoRegion]]],
        ["Regions", Regions.REGIONS.map((r) => [r.id, r.label])],
      ],
      settings.steamdbRegion
    );

    $("commissionPct").value = String(settings.commissionPct);
    const source = settings.sourceCurrency === "auto" ? detected?.currency || "USD" : settings.sourceCurrency;
    $("manualEnabled").checked = settings.manualRate.enabled;
    fillSelect($("manualFrom"), [["", steamCurrencies.map((c) => [c, c])]], settings.manualRate.enabled ? settings.manualRate.from : source);
    $("manualValue").value = settings.manualRate.value ?? "";
    $("manual-row").classList.toggle("off", !settings.manualRate.enabled);

    $("convertedOnly").checked = settings.display === "converted";
    $("rounding").value = settings.rounding;
    document.querySelectorAll(".js-target").forEach((el) => (el.textContent = settings.targetCurrency));
    for (const key of ["steamStore", "steamCommunity", "steamdb", "epic", "gog", "ggdeals"]) $(`site-${key}`).checked = settings.sites[key];
    $("thirdParty").checked = settings.thirdParty;
    $("ggdealsSteamPrice").checked = settings.ggdealsSteamPrice;
    $("ggdealsSteamPrice").disabled = !settings.sites.ggdeals;

    renderRate(table, source);
  }

  function ago(ms) {
    const m = Math.round(ms / 60000);
    if (m < 2) return "just now";
    if (m < 90) return `${m} min ago`;
    const h = Math.round(m / 60);
    if (h < 48) return `${h} h ago`;
    return `${Math.round(h / 24)} days ago`;
  }

  function renderRate(table, source) {
    const to = settings.targetCurrency;
    const now = Date.now();
    const whole = convert.prefersWholeUnits(to, table);
    // Estimates as the pages show them (rounding applied).
    const fmtEst = (n, c) => {
      const d = convert.displayAmount(n, settings.rounding, whole);
      return money.formatMoney(d.value, c, steamSpec(c), { places: d.places ?? undefined });
    };
    $("rounding-hint").textContent =
      settings.rounding === "auto"
        ? whole
          ? `Automatic: whole ${to}, rounded up (132.21 → 133), because one ${to} is worth less than 10 US cents.`
          : `Automatic: ${to} keeps its decimals.`
        : settings.rounding === "whole"
          ? "Estimates are rounded up to whole units (132.21 → 133)."
          : "Estimates keep their decimals.";

    const r = convert.resolveRate({ from: source, to, table, settings, now });
    $("display-hint").textContent =
      settings.display === "converted"
        ? "On: each price shows only the converted amount, in the site's own style."
        : "Off: the original price stays, with the estimate next to it.";
    const warn = $("rate-warn");
    warn.hidden = true;
    warn.classList.remove("bad");

    if (!r.ok) {
      $("rate-main").textContent = `1 ${source} = ? ${to}`;
      $("rate-sub").textContent = "";
      warn.hidden = false;
      warn.classList.add("bad");
      warn.textContent =
        {
          "no-rates": "No exchange rates yet. Prices are left unchanged until a rate is available. Check your connection and press Refresh, or enter your own rate under Bank fees.",
          "rates-expired": "The saved exchange rates are more than 30 days old, so prices are left unchanged. Press Refresh or enter your own rate.",
          "pair-unavailable": `No exchange rate is available for ${to}. Prices are left unchanged; choose another currency or enter your own rate.`,
        }[r.reason] || "Exchange rate unavailable.";
    } else {
      $("rate-main").textContent = source === to ? `Prices are already in ${to}` : `1 ${source} = ${trim(r.rate)} ${to}`;
      const pct = source === to ? 0 : settings.commissionPct;
      $("rate-sub").textContent =
        source === to
          ? ""
          : pct
            ? `With ${pct}% bank commission: ${trim(r.rate * (1 + pct / 100))} ${to} (${fmt(10, source)} ≈ ${fmtEst(10 * r.rate * (1 + pct / 100), to)})`
            : `${fmt(10, source)} ≈ ${fmtEst(10 * r.rate, to)}`;
      const example = fmtEst(19.99 * r.rate * (1 + pct / 100), to);
      if (source !== to) {
        $("display-hint").textContent =
          settings.display === "converted"
            ? `On: each price shows only the estimate, e.g. ${example}, in the site's own style. Hover a price to see the original.`
            : `Off: the original price stays, with the estimate next to it: ${fmt(19.99, source)} ≈ ${example}.`;
      }
      if (r.freshness === "stale") {
        warn.hidden = false;
        warn.textContent = "These rates are more than 3 days old because the rate services could not be reached. Estimates may be off.";
      }
    }

    const meta = $("rate-meta");
    if (r.ok && r.source === "manual") meta.textContent = "Your own rate.";
    else if (store.rateTable) {
      const t = store.rateTable;
      meta.textContent = `Market rate · ${t.providerLabel || t.provider} · published ${ago(now - (t.providerUpdatedAt ?? t.fetchedAt))}`;
    } else meta.textContent = "";
    $("attribution").replaceChildren();
    if (store.rateTable?.providerHomepage) {
      const a = document.createElement("a");
      a.href = store.rateTable.providerHomepage;
      a.target = "_blank";
      a.rel = "noopener";
      a.textContent = store.rateTable.providerLabel;
      $("attribution").append("Market rates by ", a, ".");
    }
    if (store.rateStatus && !store.rateStatus.ok) {
      warn.hidden = false;
      warn.textContent += (warn.textContent ? " " : "") + "Last update attempt failed.";
    }
  }

  function trim(n) {
    return n >= 100 ? n.toFixed(2) : n >= 1 ? n.toFixed(4) : n.toPrecision(4);
  }

  /* ---------- saving ---------- */

  let savedTimer;
  async function save(patch, message = "Saved") {
    settings = Settings.normalize({ ...settings, ...patch });
    await chrome.storage.local.set({ [Settings.STORAGE_KEY]: settings });
    $("saved").textContent = message;
    clearTimeout(savedTimer);
    savedTimer = setTimeout(() => ($("saved").textContent = ""), 2000);
  }

  function chooseCurrency(code) {
    if (!code) return;
    $("currency-search").value = "";
    save({ targetCurrency: code, targetCurrencySource: "user", setupDone: true }, `Prices will be shown in ${code}`);
  }

  /** Re-run local detection now (only on request) and switch to that currency. */
  async function resetToLocal() {
    const d = localeDetect.detectHere();
    const detection = { country: d.country, currency: d.currency, confidence: d.confidence, reason: d.reason, signals: d.signals, at: Date.now() };
    await chrome.storage.local.set({ localDetection: detection });
    if (!d.currency || d.confidence === "none") {
      $("saved").textContent = "Couldn't detect your local currency. Please choose it from the list.";
      return;
    }
    await save({ targetCurrency: d.currency, targetCurrencySource: "detected", setupDone: true }, `Prices will be shown in ${d.currency} (${countryName(d.country)})`);
  }

  function bind() {
    $("enabled").addEventListener("change", (e) => save({ enabled: e.target.checked }));
    $("targetCurrency").addEventListener("change", (e) => chooseCurrency(e.target.value));
    $("currency-search").addEventListener("input", renderCurrencyPicker);
    $("currency-search").addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        const first = [...$("targetCurrency").options].find((o) => o.value);
        if (first) chooseCurrency(first.value);
      }
    });
    $("setup-keep").addEventListener("click", () =>
      save({ setupDone: true, targetCurrencySource: settings.targetCurrencySource === "default" ? "user" : settings.targetCurrencySource }, `Prices will be shown in ${settings.targetCurrency}`)
    );
    $("setup-change").addEventListener("click", () => {
      $("currency-search").focus();
      $("currency-search").scrollIntoView({ block: "center" });
    });
    $("sourceCurrency").addEventListener("change", (e) => save({ sourceCurrency: e.target.value }));
    $("steamdbRegion").addEventListener("change", (e) => save({ steamdbRegion: e.target.value }));
    $("commissionPct").addEventListener("change", (e) => save({ commissionPct: e.target.value === "" ? 0 : e.target.value }));
    const saveManual = () =>
      save({
        manualRate: { enabled: $("manualEnabled").checked, from: $("manualFrom").value, to: settings.targetCurrency, value: $("manualValue").value },
      });
    $("manualEnabled").addEventListener("change", () => {
      if ($("manualEnabled").checked && !(Number($("manualValue").value) > 0)) {
        $("manual-row").classList.remove("off");
        $("manualValue").focus();
        $("saved").textContent = "Enter a rate to use it.";
        return;
      }
      saveManual();
    });
    $("manualFrom").addEventListener("change", saveManual);
    $("manualValue").addEventListener("change", () => {
      if (Number($("manualValue").value) > 0 && !$("manualEnabled").checked) $("manualEnabled").checked = true;
      saveManual();
    });
    $("convertedOnly").addEventListener("change", (e) => save({ display: e.target.checked ? "converted" : "both" }));
    $("rounding").addEventListener("change", (e) => save({ rounding: e.target.value }));
    for (const key of ["steamStore", "steamCommunity", "steamdb", "epic", "gog", "ggdeals"]) {
      $(`site-${key}`).addEventListener("change", (e) => save({ sites: { ...settings.sites, [key]: e.target.checked } }));
    }
    $("thirdParty").addEventListener("change", (e) => save({ thirdParty: e.target.checked }));
    $("ggdealsSteamPrice").addEventListener("change", (e) => save({ ggdealsSteamPrice: e.target.checked }));
    $("refresh").addEventListener("click", async () => {
      const btn = $("refresh");
      btn.disabled = true;
      btn.textContent = "Refreshing…";
      try {
        await chrome.runtime.sendMessage({ type: "refresh-rates" });
      } finally {
        btn.disabled = false;
        btn.textContent = "Refresh";
      }
    });
  }

  async function load() {
    store = await chrome.storage.local.get([Settings.STORAGE_KEY, "rateTable", "rateStatus", "detected", "customCurrencies", "localDetection"]);
    settings = Settings.normalize(store[Settings.STORAGE_KEY]);
    render();
  }

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === "local") load();
  });

  $("version").textContent = `v${chrome.runtime.getManifest().version}`;
  bind();
  load();
  // Ask the background to refresh if the cache is old (no-op otherwise).
  chrome.runtime.sendMessage({ type: "get-rates" }).catch(() => {});
})();
