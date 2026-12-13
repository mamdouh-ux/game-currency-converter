# Game Currency Converter

A Chrome / Brave extension that shows game prices on **Steam**, **SteamDB**, the **Epic Games Store**, **GOG** and **GG.deals** in **your own currency** (any of 160+), optionally including your bank's card conversion fee.

```
19,99€ ≈ 495 Kč          (Czechia, charged in euros, 2% bank fee)
1 299 руб. ≈ NT$ 520    (Taiwan, using a ruble-priced Steam account)
```

Steam or Epic may charge you in a different currency from the one you think in. For example, Czechia is charged in euros, and many countries in the Middle East, Latin America and South Asia in U.S. dollars. This extension shows the estimated amount in your currency right next to every price.

It started as a fork of [Steam Currency Converter](https://github.com/solidet-com/steam-currency-converter) by Solidet (MIT licence); see [Credits](#credits-and-licence).

| First run | Settings |
|---|---|
| ![First-run setup](docs/images/setup.png) | ![Settings](docs/images/settings.png) |

## Features

- **Five sites, one currency**: Steam Store and Community, SteamDB, Epic Games Store, GOG and GG.deals. You pick your currency once and it applies everywhere.
- **Your real Steam price on GG.deals**: GG.deals only has some regions, so its Steam offer can be another region's price. On game and DLC pages the extension shows what Steam actually charges in your Steam region, right under GG.deals' Steam offer.
- **Your local currency, detected privately**: on first install the extension guesses your country from your computer's time zone, with no location permission and no network request, and asks you to confirm.
- **Any source currency**: each price is converted from the currency the store actually shows it in. Your currency and the store's currency are independent.
- **Bank commission** (optional, default 0%): a percentage added on top of the exchange rate, if your bank charges one for foreign-currency payments.
- **Automatic exchange rates**: refreshed every 6 hours from free public sources, with the source and age shown. You can also enter your own rate.
- **"Show [currency] only"**: off shows `19,99€ ≈ 495 Kč`; on replaces each price with just the estimate, styled like the page. Hover any price for the original and the full calculation.
- **Sensible rounding**: by default, whole units for low-value currencies (JPY, INR, CZK…, always rounded up) and normal decimals for others (EUR, GBP, CHF…).
- **Per-site switches**, **Alt+Shift+Q** to turn conversion on or off, and **custom currencies** (Big Mac, coffee…).
- **Other extensions (optional, off by default)**: small labels next to prices shown by the SteamDB and Augmented Steam extensions.

## Supported stores

| Store | What is converted | How the price's currency is known |
|---|---|---|
| **Steam Store / Community** | Game, DLC and bundle pages, sales, search, wishlist, cart and estimated total, wallet, Community Market | Steam's page data and wallet. Wallet and market values get no bank commission |
| **SteamDB** | Your region's row in the regional price table, the summary, package and bundle lists, the sales list, and all-time/2-year low labels | SteamDB's region codes. Only your region is converted, never other regions that also use "$" |
| **GG.deals** | Current prices, prices before a discount, GG.deals' "~" estimates (after voucher and shop fee), historical lows, bundle tiers and bundle pop-ups on game, DLC, pack, deals, search, wishlist and home pages | GG.deals' selected region (US → USD, Brazil → BRL, euro countries → EUR, …); prices must be written in that currency. Fee labels, descriptions and filters are left alone |
| **GOG** | Current prices, prices before a discount, "lowest price in the last 30 days" (marked as a past price), editions, DLC lists and the cart total on product pages; home page, catalog, search and sales | GOG's own currency setting on the page (its "prices in …" setting and the footer's currency picker must agree). GOG writes "$" for several currencies (US, Australian, Canadian dollars…), so the sign alone never decides. Price-range filters and text are left alone |
| **Epic Games Store** | Every element that is exactly one price: home page, product pages, editions, add-ons, bundles, browse, search, sales, wishlist, cart (items, price, sale discount, subtotal) | Epic's page data when present, otherwise the way prices are written in the page's language (in English, a bare "$" is only ever US dollars; Canadian dollars are "CA$", etc.). If it's ambiguous, nothing is converted. Reward balances and $0.00 are left alone; taxes are never invented |

Not converted: the SteamDB and GG.deals price-history charts, and the checkout and purchase screens of Steam, Epic and GOG. The checkout is excluded on purpose, so the extension never touches payment forms.

## How the estimate is calculated

```
Estimate = price × exchange rate × (1 + commission% / 100)
```

Example: Steam shows `19,99€`, the market rate is 24.27 CZK per EUR, and your bank adds 2%: `19.99 × 24.27 × 1.02 = 494.8`, shown as **495 Kč**.

- **Exchange rate** is the *market reference rate* (mid-market) from the rate source. Banks sell currency at their own rate, usually a bit worse.
- **Commission** is an extra percentage your bank may add for paying in a foreign currency. It is added once. It is not added to Steam Wallet balances, Community Market values or Epic reward amounts, which are not card charges.
- **Own rate**: if you know your bank's actual selling rate, enter it under *Bank fees*. Then set the commission to 0 if that rate already includes the bank's markup, so the fee isn't counted twice.
- **Estimates only**: the actual charge on your statement can differ.
- **Historical prices** (lowest recorded, all-time low, 2-year low) are converted at **today's** rate and marked `*`.

If no valid rate is available (no internet, all sources down, or the cached rate is more than 30 days old), **prices are left unchanged** rather than showing a wrong number. Rates older than 3 days are still used but flagged as stale in the popup and in every tooltip.

### Exchange-rate sources

Tried in order. The first one that has your currencies is used:

1. [ExchangeRate-API](https://www.exchangerate-api.com) open access (daily, attribution shown in the popup)
2. [fawazahmed0 currency-api](https://github.com/fawazahmed0/exchange-api) (daily, public domain), with a jsDelivr fallback
3. [Frankfurter](https://frankfurter.dev) (European Central Bank rates; fewer currencies)

## Your currency

**On first install** the extension guesses your country and currency:

- **Primary signal: your computer's time zone.** It's set by your operating system for where you live, and a VPN doesn't change it.
- **Supporting signal: the region in your browser language** (e.g. `cs-CZ`). It never overrides the time zone, because many people use `en-US` wherever they live.
- **Not used:** Steam or Epic account countries and IP addresses, because they follow accounts and VPNs rather than where you live.

The setup card shows the guess, explains it, and asks you to keep it or choose another currency. If the signals disagree, it says so. If there's no usable signal (e.g. a UTC time zone), it asks you to choose and shows US dollars until you do.

**After that, your currency only changes when you change it**: not when you use a VPN, travel, change networks, visit a store in another currency, or change your browser language. *Use my local currency* in the popup re-runs the detection on request.

The time-zone and currency tables come from the IANA time zone database and Unicode CLDR (`scripts/generate-geo-data.js`).

## Install (Chrome or Brave on Windows)

1. Download `game-currency-converter-<version>-chrome.zip` from the [latest release](https://github.com/mamdouh-ux/game-currency-converter/releases/latest).
2. Extract it to a folder you will keep, for example `C:\Users\<you>\Extensions\game-currency-converter`.
3. Open `chrome://extensions` (Brave: `brave://extensions`), turn on **Developer mode**, click **Load unpacked**, and select the extracted folder (the one containing `manifest.json`).
4. Confirm or change your currency on the setup page that opens, then pin the extension (puzzle-piece icon → pin).

### Updating

1. Extract the new ZIP **over the same folder**, replacing the files.
2. On `chrome://extensions`, click **reload** ↻ on the extension card, then reload open store tabs.

The extension has a fixed ID, so **your settings are kept**, even if you move the folder or load it from a new one, and the setup screen doesn't appear again.

## Settings

| Setting | Default (new install) | Notes |
|---|---|---|
| Your currency | Detected local currency | Searchable by code, currency name or country |
| Show [currency] only | Off | On: only the estimate, styled like the page |
| Rounding | Automatic | Whole units (rounded up) for currencies worth under 10 US cents, otherwise decimals. Or *Round up to whole units* / *Exact* |
| Websites | All on | Steam Store, Steam Community, SteamDB, Epic Games Store, GOG, GG.deals, each separately |
| Show my own Steam price on GG.deals | On | Your Steam region's real price under GG.deals' Steam offer, when it differs |
| Other extensions' prices | Off | Labels next to SteamDB / Augmented Steam extension prices |
| Bank conversion commission | 0% | 0–100 |
| Use my own exchange rate | Off | For one currency pair, e.g. 1 EUR = 24.10 CZK |
| Advanced: Steam charges me in | Automatic | Detected from Steam pages |
| Advanced: My SteamDB price region | Automatic | The region Steam reports for you, else the one for your country (e.g. Argentina → LATAM – U.S. Dollar) |

## Privacy and permissions

- **Permissions:** `storage` only (settings and cached rates, kept in your browser).
- **Sites:** scripts run only on `store.steampowered.com`, `steamcommunity.com`, `steamdb.info`, `store.epicgames.com`, `www.gog.com` and `gg.deals`. Login, sign-up, account settings, checkout, purchase, code-redemption and shop-redirect pages are excluded.
- **Network:** requests go only to the exchange-rate sources above (no cookies, nothing about you), plus Steam's public price service: once when you're logged out of Steam (to tell which currency Steam uses for your country), and on GG.deals game/DLC pages to show your own Steam price (only the game's Steam ID and your 2-letter Steam country are sent; answers are kept for an hour and forgotten when the browser closes). That GG.deals feature can be switched off.
- **Country detection** uses only your time zone and browser language, read locally. No location permission, no IP lookup, nothing sent anywhere.
- **No** analytics, tracking, ads, accounts or telemetry. It doesn't read logins, cookies, payment details or browsing history, and it never clicks, buys or changes anything on your account.

## Browser compatibility

Tested with automated real-browser tests in **Chrome 155** and **Brave** (Chromium 155) on Windows 11. Other Chromium browsers (Edge, Opera, Vivaldi) should work the same way but are not tested. A Firefox package is built but not tested.

## Known limitations

- **Estimates only**: market rate + your commission isn't exactly your card charge.
- **Epic Games Store, GG.deals and SteamDB block automated browsers**, so their support was tested against real pages saved from a normal browser (10 Epic pages: home, product, sale, add-on, bundle, browse, search, free games, wishlist, cart; 10 GG.deals pages: home, game, sale, DLC, pack, bundle pop-up, deals, search, wishlist, and a game page in another region) plus synthetic test pages, including other currencies and locales. GOG was checked on live pages (home, catalog, product pages with editions and DLCs) and on synthetic pages for euros, signs written after the number and conflicting currency settings. Live behaviour in every country and currency can't be checked first-hand. If something isn't converted, please open an issue with the page link.
- **SteamDB price-history chart** is not converted. SteamDB pages that don't show which currency they're in are left unchanged.
- **Other-extension labels** were tested against those extensions' markup from their source code, not with live data.
- **Steam renames its page styles every few months.** Elements that contain nothing but a price are still converted.
- **Steam client (Millennium/Extendium), Epic Games Launcher and Firefox** are not supported or tested.
- **VPN** ([upstream #7](https://github.com/solidet-com/steam-currency-converter/issues/7)): when logged in, Steam keeps charging in your account's region and the extension follows what Steam shows. Your own currency is never changed by a VPN.

## Troubleshooting

| Problem | Fix |
|---|---|
| Prices aren't converted | Open the popup. A red message there explains why (no rate yet, rate too old, no rate for your currency). Press **Refresh** or set your own rate, and check the store's switch under *Websites* |
| Wrong currency on first run | Choose yours in the popup. It's never changed again unless you change it |
| Epic prices not converted | Reload the page. If they still aren't converted, the page's currency couldn't be identified for certain (e.g. prices in two currencies), so the extension doesn't guess: please report the page |
| Nothing on SteamDB's summary or lists | Pick your region (e.g. *LATAM - U.S. Dollar*) in SteamDB's currency picker, or set *My SteamDB price region* under *Advanced* |
| Want to see how an amount was calculated | Hover it: rate, source, date and commission are listed |

## Development

Requirements: Node.js 20+ and Chrome or Brave. No build step is needed to run it: load the repository folder with **Load unpacked**.

```bash
npm install              # one dev dependency: puppeteer-core (drives your installed Chrome)
npm test                 # unit tests
npm run test:browser     # real-browser tests on offline fixtures, throwaway profile
node test/browser/run.js --live                  # also live Steam pages
node test/browser/run.js --live --browser=brave  # same in Brave
npm run build            # dist/*.zip for Chrome/Brave and Firefox, plus dist/unpacked
node scripts/render-icons.js       # icons from src/assets/icon.svg
node scripts/generate-geo-data.js  # refresh time zone / currency tables
```

Code layout:

- `src/core/`: pure logic (parsing, formatting, rates, conversion, settings, regions, local-currency detection), unit-tested in Node.
- `src/content/`: page scripts (`steam.js`, `steamdb.js`, `epic.js`, `gog.js`, `ggdeals.js`, `thirdparty.js`) and shared `common.js`.
- `src/background.js`: exchange rates, first-run setup, settings migration.
- `src/options/`: the popup / settings page.

To test against real SteamDB or Epic pages without automated browsing, save pages in your browser (Ctrl+S → "Webpage, Single File") into a folder and run `SEGC_STEAMDB_SAMPLES=<folder> npm run test:browser` (SteamDB) `SEGC_EPIC_SAMPLES=<folder> npm run test:browser` (Epic) `SEGC_GGDEALS_SAMPLES=<folder> npm run test:browser` (GG.deals) or `SEGC_GOG_SAMPLES=<folder> npm run test:browser` (GOG). Don't commit those files.

## Roadmap ideas (not in this release)

Price alerts in your currency, multiple card/bank profiles, recording actual bank charges to calibrate estimates, a checkout cost breakdown, and translations of the extension's own interface.

See [CHANGELOG.md](CHANGELOG.md) for what changed.

## Credits and licence

Based on **Steam Currency Converter** by **Solidet**: [Mahmut Sacit Meydanal (Trsnaqe)](https://github.com/Trsnaqe), [Fudayl Çavuş](https://github.com/fudaylcavus) and contributors. Their history is preserved in this repository.

Released under the [MIT License](LICENSE). See [NOTICE.md](NOTICE.md).

**Disclaimer:** amounts are estimates for information only and may be wrong or out of date. Check the actual price and your bank's charge before buying. Not affiliated with Valve, Steam, Epic Games, GOG, GG.deals or SteamDB. Product names are used only to describe compatibility.
