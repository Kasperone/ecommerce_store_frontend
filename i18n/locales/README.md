# Internationalization (i18n)

Locales are registered in `nuxt.config.ts`. Number formats and the Polish plural rule live in `i18n/i18n.config.ts`. Storefront prices do not use those number formats; they go through `useCurrencyPreference` and `formatMoney` in `shared/utils/money.ts`.

## Files

`nuxt.config.ts` sets `langDir: 'locales'`, `defaultLocale: 'en'`, and `strategy: 'prefix_except_default'`. Each locale's `files` array is the seven JSON files below. English has no URL prefix; Polish is `/pl/`.

```
i18n/
├── i18n.config.ts          # numberFormats, pluralRules.pl
└── locales/
    ├── en/
    │   ├── common.json
    │   ├── home.json
    │   ├── product.json
    │   ├── cart.json
    │   ├── legal.json
    │   ├── cookies.json
    │   └── blocks.json
    ├── pl/                 # same seven files
    └── README.md
```

Locale entries use `language` (`en-US`, `pl-PL`), not `iso`:

```typescript
locales: [
  {
    code: 'en',
    language: 'en-US',
    name: 'English',
    files: ['en/common.json', 'en/home.json', 'en/product.json', 'en/cart.json', 'en/legal.json', 'en/cookies.json', 'en/blocks.json'],
  },
  {
    code: 'pl',
    language: 'pl-PL',
    name: 'Polski',
    files: ['pl/common.json', 'pl/home.json', 'pl/product.json', 'pl/cart.json', 'pl/legal.json', 'pl/cookies.json', 'pl/blocks.json'],
  },
]
```

## Number formats

`numberFormats` is in `i18n/i18n.config.ts`, not `nuxt.config.ts`.

- `en.currency` is USD. `pl.currency` is PLN. Both also define a `decimal` format (2 fraction digits).
- `eur.currency` is EUR. `eur` is not a locale; it is an extra format key on the same object.
- `pluralRules.pl` is `plPluralIndex` from `shared/utils/plPlural.ts`. English keeps vue-i18n's built-in rule. Polish strings use four forms: `zero | one | few | many`.

## Prices

There is no `useCurrency()` composable and no `formatPrice` helper. The shopper's currency is independent of the UI locale.

- `useCurrencyPreference()` (`app/composables/useCurrencyPreference.ts`) returns `{ currency, setCurrency, currencies }`. `currencies` is `CURRENCIES` from `shared/utils/money.ts`: USD, PLN, EUR.
- First visit defaults with `defaultCurrencyForLocale`: `pl` → PLN, anything else → USD. A guest choice is a `currency` cookie. A signed-in shopper's `preferred_currency` wins after the preferences query resolves.
- Product payloads expose `price_usd`, `price_pln`, and `price_eur` (each nullable; the backend requires at least one). There is no `prices: { USD, PLN }` object.
- `selectPrice(product, currency)` picks that column, then falls back USD → PLN → EUR.
- `formatMoney(amount, currency, locale)` formats with `Intl.NumberFormat` and `currencyDisplay: 'narrowSymbol'`. `formatMoneyCompact` is the chart-axis variant. `locale` only changes separators: `formatMoney(1234.5, 'PLN', 'pl')` is `1234,50 zł` (nbsp before `zł`); `formatMoney(1234.5, 'PLN', 'en')` is `zł 1,234.50`.

`ShopPriceDisplay` is the storefront wiring:

```typescript
const { t, locale } = useI18n()
const { currency } = useCurrencyPreference()

const picked = selectPrice(variant ?? product, currency.value)
const formatted = picked ? formatMoney(picked.amount, picked.currency, locale.value) : null
```

`$n(amount, 'currency')` is not this path. The `currency` number format exists, and it is tied to the active locale (English → USD, Polish → PLN). A Polish UI can still show USD, so `formatMoney` takes the currency explicitly.

## Top-level keys

Same keys in `en/` and `pl/`. Nested keys are whatever is inside these objects; this list is only the roots.

| File | Roots |
|---|---|
| `common.json` | `impersonation`, `header`, `admin`, `account`, `navigation`, `search`, `footer`, `actions`, `messages`, `auth`, `authExtra`, `wishlist`, `errorPage`, `paymentTerms` |
| `home.json` | `hero` |
| `product.json` | `details`, `actions`, `stock`, `catalog`, `pdp`, `category`, `collection`, `productTag`, `reviews`, `price`, `variants`, `giftCard`, `currency`, `omnibus`, `related` |
| `cart.json` | `cart`, `checkout`, `orders`, `payment` |
| `legal.json` | `legal` |
| `cookies.json` | `cookies` |
| `blocks.json` | `blocks` |

Checkout copy is `cart.json`'s `checkout` object, not a separate `checkout.json`.

## Adding a message file

1. Add the JSON under both `i18n/locales/en/` and `i18n/locales/pl/`.
2. Append the path to **both** `files` arrays in `nuxt.config.ts`. A file that is not listed there is not loaded.
3. Leave `numberFormats` in `i18n/i18n.config.ts`.

## Adding a locale

1. Copy `i18n/locales/en/` to `i18n/locales/<code>/` and translate it.
2. Add a `locales` entry in `nuxt.config.ts` (`code`, `language`, `name`, `files`).
3. Add that code's `currency` and `decimal` entries in `i18n/i18n.config.ts`. A new plural rule, if the built-in one is wrong, also goes there.
4. Prices still need a `CurrencyCode` the shopper can select. That set is `CURRENCIES` / `PRICE_FIELD` in `shared/utils/money.ts`, not the locale list. Adding a currency code is an application change, not a JSON file.

## Checking a locale

`npm run dev`, then the header or footer language button. It renders the current code as `EN` or `PL` and calls `setLocale` to the other one.
