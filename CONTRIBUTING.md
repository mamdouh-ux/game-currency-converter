# Contributing to Game Currency Converter

Bug reports and pull requests are welcome.

## Reporting issues

Open an issue at https://github.com/mamdouh-ux/game-currency-converter/issues and include:

- the page URL where a price is wrong or not converted,
- what you expected and what you saw (a screenshot helps),
- the settings from the popup (target currency, Steam currency, SteamDB region, commission),
- your browser and its version.

Please check existing issues first.

## Pull requests

1. Fork the repository and create a branch.
2. Keep changes focused, and explain the reason in the commit message.
3. Run the tests before opening the pull request:

   ```bash
   npm install
   npm test
   npm run test:browser
   ```

4. Add a test for any bug you fix (unit test in `test/unit/`, or a browser check in `test/browser/suites/` with a synthetic fixture in `test/fixtures/`). Fixtures must be written by hand to mimic a page's structure; don't commit pages copied from Steam or SteamDB.

## Currency formats

Steam-style formats live in `src/data/locales.js` (`BASE_CURRENCIES` / `CURRENCY_INFORMATIONS`). Please link a source for the format you add, for example:

```javascript
{
  id: 42,
  abbr: "DKK",
  symbol: "kr",
  hint: "Danish Krone",
  multiplier: 100,
  unit: 1,
  format: { places: 2, hidePlacesWhenZero: false, symbolFormat: " kr", thousand: ".", decimal: ",", right: true },
},
```

Currencies without an entry are formatted with their ISO code (`CZK 1,234.56`).

## Steam selectors

Steam renames some CSS classes every few months. Known price selectors are in `src/data/selectors.js`. When adding one, also check whether the generic "element contains exactly one price" fallback in `src/content/steam.js` already covers it.

## Origin

This project is a fork of [Steam Currency Converter](https://github.com/solidet-com/steam-currency-converter) by Solidet. Contributions to the original project are credited in the git history.
