# Changelog

## 3.2.0

### Added
- **GOG** support: current prices, prices before a discount, "lowest price in the last 30 days" (marked as a past price), editions, DLC lists and the cart total on product pages, plus the home page, catalog, search and sales. The page's currency comes from GOG's own currency setting on the page (its "prices in …" setting and the footer's currency picker must agree), because GOG writes "$" for several currencies; prices must be written with that currency's sign. On product pages the estimate appears as a small label under the big price, and fixed-height DLC rows keep one line per price. Checkout, order and code-redemption pages are excluded.
- Popup: a GOG switch under Websites.

## 3.1.0

### Added
- **GG.deals** support: current prices, prices before a discount, GG.deals' "~" estimates (after voucher and shop fee), historical lows (marked as converted at today's rate), bundle tiers and bundle pop-ups, on game, DLC, pack, deals, search, wishlist and home pages. The page's currency comes from GG.deals' selected region, and prices must be written in that currency; on USD pages each offer is also cross-checked with GG.deals' own price number. Fee labels, descriptions, filters and tooltips are left alone. Narrow price boxes show the estimate on its own line or as a small label.
- **Your own Steam price on GG.deals**: GG.deals has no regional price for every Steam region (for example the MENA, LATAM, CIS and South Asia U.S.-dollar regions), so its Steam offer can be another region's price. On game and DLC pages the extension asks Steam's public price service for the game's price in your Steam country (only the Steam app ID and the country are sent; cached for an hour, cleared when the browser closes) and shows it under GG.deals' Steam offer when it differs. Can be switched off in the popup.

## 3.0.0: Game Currency Converter

First release of this fork, based on Steam Currency Converter 2.0.16 (upstream tag `V2.0.16`, whose manifest still said 2.0.15).

### Added
- **Epic Games Store** support: home page, product pages, editions, add-ons, bundles, browse, search, sales, wishlist and cart (items, price, sale discount and subtotal). The currency of each page is read from the page itself, never assumed from the user's country (Epic sells in ~43 local currencies and region-specific USD): Epic's page data when present, otherwise the way prices are written in the page's language ("$" in English is US dollars, "CA$" Canadian…). If it is ambiguous, nothing is converted. Taxes are never invented, reward balances get no bank commission, and checkout/purchase pages are excluded.
- **SteamDB.info** support: your region's row in the regional price table, the summary block, package and bundle lists, the sales list, and all-time/2-year low labels. Prices are matched by SteamDB's region code and cross-checked with SteamDB's price-in-cents data, so other regions that also use "$" are never converted. Historical prices are marked as converted at today's rate.
- **Local currency on first install**, guessed privately from the computer's time zone (browser language as a supporting signal; no location permission or network request), with a setup card that explains the guess and asks the user to keep or change it. After that the currency changes only when the user changes it.
- **Searchable currency picker** (code, currency name or country) and "Use my local currency" to re-detect on request.
- **Bank commission** setting (default 0%) and an optional **manual exchange rate**.
- **"Show [currency] only"** switch: either the original price with the estimate next to it, or only the estimate in the page's own style. Every estimate has a tooltip with the rate, source, date and commission.
- **Rounding**: Automatic (whole units for currencies worth under 10 US cents, rounded up; decimals otherwise), Round up to whole units, or Exact.
- **Per-site switches** for Steam Store, Steam Community, SteamDB and Epic Games Store.
- **Optional, off by default**: estimates next to prices from the SteamDB and Augmented Steam extensions, without editing their text (upstream #27, #32).
- Exchange-rate provider fallback chain with validation; the source and age of the rate are shown, stale rates are flagged, and prices are left unchanged when no valid rate exists.
- New name, store-neutral icon and a reorganised popup.
- Automated tests: unit tests, real-browser tests in Chrome and Brave (offline fixtures and live Steam pages), and an update-in-place test. Cross-platform build script (`npm run build`).

### Fixed (from the original extension)
- A missing exchange rate silently fell back to 1, showing unconverted numbers with the target currency's symbol.
- Auto-detected store currency could overwrite the user's chosen currencies (upstream #11).
- Prices stopped converting when Steam renamed CSS classes (upstream #8, #16, #31): elements containing exactly one price are now converted even with unknown class names.
- Only the first thousands separator was removed (`$1,234,567`); cart totals over 1,000 (upstream #21).
- Re-rendered prices could be converted twice; conversion is always computed from the remembered original text, so a commission is never applied twice.
- "$" could be matched inside other currencies' symbols such as "R$", "A$" or "Mex$".
- Release tags didn't match the manifest version; the build now refuses to package mismatched versions.

### Changed
- Settings are stored in one object; settings of the original extension are migrated (target currency, on/off, "tax" becomes the commission).
- Exchange rates are fetched once, USD-based, in the background worker; cross rates are derived.
- The page helper script only answers three whitelisted values instead of any page variable.
- Extension pages use system fonts instead of loading Google Fonts.

### Removed
- Turkish lira (truncgil) and Argentine peso (ambito) special rate sources, which were blocked by CORS/Cloudflare (upstream #17).
- The in-page changelog pop-up and the first-run tab opened from Steam pages (replaced by the setup card).
