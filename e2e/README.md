# E2E (Playwright)

End-to-end tests for the e-commerce frontend, driving real Nuxt dev (`:3000`) against a real FastAPI backend (`:8000`) and a dedicated `ecommerce_e2e` Postgres database.

## Required env

| Variable | Default | Notes |
|---|---|---|
| `E2E_BACKEND_URL` | `http://localhost:8000` | Backend base URL |
| `E2E_DB_URL` | — | Postgres connection string for `ecommerce_e2e` (required) |

The backend uvicorn process needs:

| Variable | Value | Reason |
|---|---|---|
| `DATABASE_URL` | `postgresql://postgres:...@localhost:5433/ecommerce_e2e` | Separate DB so E2E doesn't fight pytest's `ecommerce_test` |
| `RESEND_API_KEY` | `""` | Empty → email sends fail silently; E2E asserts on API responses, not email contents |
| `ACCESS_TOKEN_EXPIRE_MINUTES` | `2` | Required by `refresh.spec.ts` (PR2). Field is `int` in `app/core/config.py`. TTL=1 collides with the auth store's proactive-refresh window (60s) and hammers `/auth/refresh` until the 30/hour rate limit trips; TTL=2 spaces refreshes 60s apart. The refresh test waits 130s. |

## Local prep (one-time)

> Commands assume the backend's `docker-compose` Postgres (`localhost:5433`).
> Using a database on another host? Swap `localhost` for its address.

```bash
# Create the DB (start it first: cd ecommerce_store_backend && docker-compose up -d postgres)
psql -h localhost -p 5433 -U postgres -c "CREATE DATABASE ecommerce_e2e"

# Apply migrations to ecommerce_e2e
cd ecommerce_store_backend
DATABASE_URL=postgresql://postgres:postgres@localhost:5433/ecommerce_e2e \
  .venv/bin/alembic upgrade head

# Install Chromium and WebKit for Playwright (one-time)
cd ../ecommerce_store_frontend
npm run e2e:install
```

## Run

```bash
# Terminal 1: backend pointed at the E2E DB
cd ecommerce_store_backend
DATABASE_URL=postgresql://postgres:postgres@localhost:5433/ecommerce_e2e \
  RESEND_API_KEY="" \
  ENVIRONMENT=development \
  .venv/bin/uvicorn app.main:app --port 8000

# Terminal 2: run the suite (Nuxt dev launched by Playwright's webServer)
cd ecommerce_store_frontend
E2E_DB_URL=postgresql://postgres:postgres@localhost:5433/ecommerce_e2e \
  npm run e2e

# Or interactively
E2E_DB_URL=... npm run e2e:ui
```

## Layout

**114 committed specs** across 8 area directories plus the root seed spec
(`e2e/seed.spec.ts`). Keep this count honest — it is the census. A per-feature
ledger under `.claude/notes/` is not in this repo.

```
e2e/
├── seed.spec.ts          # agents' seed test: boot + auth conventions (also runs as a cheap smoke spec)
├── fixtures/
│   ├── apiClient.ts      # Playwright request + pg wrapper (register, login, mark verified, trip lockout, product+image CRUD ...)
│   ├── images/           # tiny PNG fixtures committed to the repo for admin/product-gallery.spec.ts
│   └── testUser.ts       # KNOWN_USER, KNOWN_ADMIN, randomEphemeralUser()
├── helpers/
│   └── uinputnumber.ts   # clear/set wrappers for Nuxt UI UInputNumber (raw DOM mutation doesn't sync to v-model)
├── seed/
│   └── global-setup.ts   # truncates auth tables + seeds known users (runs once before all tests)
├── auth.setup.ts         # logs in KNOWN_USER via API, stashes refresh cookie to playwright/.auth/user.json
├── a11y/        (42)     # focus order, 320px reflow, page-level WCAG sweeps, accessible names
├── account/     (13)     # profile, currency, orders, security, sessions, privacy, wishlist, reviews, RMA, invoices, quotes, reorder
├── admin/       (32)     # the back-office: catalog, orders, staff/RBAC, CMS, settings, reports ...
├── auth/         (5)     # login, register, password-reset, refresh, lockout
├── checkout/    (16)     # cart → checkout, payments, coupons, VAT, gift cards, net terms, PL money path, faults
├── collections/  (1)     # manual collections
├── search/       (2)     # Meilisearch happy path + 503 fault injection
└── seo/          (2)     # seo-artifacts (sitemap / JSON-LD / hreflang / robots) + pl-parity

specs/                    # human-readable test plans written by the planner agent
.claude/agents/           # Playwright test agents: planner / generator / healer (committed)
```

### Nuxt UI input helpers

`UInputNumber` consumes keyboard events to manage its own state — driving it via `locator.fill('')` or DOM `.value = ''` mutation updates the displayed text but skips Vue's v-model. The form then submits the *stale* value. `e2e/helpers/uinputnumber.ts` wraps the focus + select-all + delete + tab sequence in `clearUInputNumber(locator)` and `setUInputNumber(locator, value)`; use them whenever a spec interacts with a price/stock/count field.

```ts
import { uInputNumberByLabel, setUInputNumber, clearUInputNumber } from '~/e2e/helpers/uinputnumber'

const pln = uInputNumberByLabel(page, 'PLN')
await setUInputNumber(pln, 42.5)
// ...
await clearUInputNumber(pln)
```

## Trace + report

- Failed tests drop a trace zip under `playwright/.test-results/<test>/trace.zip`.
- View: `npx playwright show-trace playwright/.test-results/<test>/trace.zip`
- HTML report: `npx playwright show-report`

## What's NOT here

By *feature*, coverage is broad. What is missing is whole **kinds** of test —
track this list. There is no feature matrix committed in this repo:

- Click-the-link email flows (covered by backend integration tests)
- **Firefox** — no Firefox project. Desktop Safari (WebKit) runs the storefront `@smoke` set (seed, login, checkout happy path, collection page). Focus-order, reflow, and the WCAG sweep stay on Chromium.
- **Mobile viewports** — `playwright.config.ts` has a `mobile` project on
  Pixel 7 (`grep: /@mobile/`). It is opt-in and thin, and it is not the 320px
  reflow sweep in `e2e/a11y/reflow.spec.ts`. Specs tagged `@mobile` today:
  `auth/login.spec.ts` (happy path), `checkout/checkout.spec.ts` (happy path),
  `checkout/guest-checkout.spec.ts`, `collections/collection-render.spec.ts`,
  `account/account-panel.spec.ts` (profile edit), and
  `account/wishlist.spec.ts`. Untagged specs do not run in that project.
- **Visual regression** — no `toHaveScreenshot`; deliberate (high maintenance
  against a Tailwind app), revisit only for the CMS block registry

Partially covered, worth knowing the edges of:

- **Polish locale** — `e2e/seo/pl-parity.spec.ts` asserts that rendered `/pl/`
  pages are free of English fallback copy (home, products, a product, cart,
  login, account, and account orders). `/pl/` is also used by
  `checkout/pl-money-path.spec.ts`, `checkout/vat-decomposition.spec.ts`, and
  `seo/seo-artifacts.spec.ts`. The `app.scripts.audit_translations` pre-deploy
  gate still checks the data layer only; it cannot see the vue-i18n fallback
  path, which is what `pl-parity` asserts.
- **Fault / error states** — `page.route` specs cover search 503
  (`search/fault-search-unavailable.spec.ts`), a dropped connection during
  checkout (`checkout/fault-offline.spec.ts`), an order-create HTTP 500
  (`checkout/fault-order-create.spec.ts`), and an invoice-download HTTP 500
  (`account/fault-invoice-download.spec.ts`). A PayU or Stripe provider
  failure is still uncovered.
- **Page-level a11y** — `e2e/a11y/wcag.storefront.spec.ts` and
  `e2e/a11y/wcag.admin.spec.ts` are page-level axe sweeps (harness
  `e2e/a11y/sweep.ts`, WCAG 2.2 AA). `e2e/a11y/wcag-baseline.json` has 96
  route keys and every value is an empty list. **Tab order** (WCAG 2.4.3) is covered for
  checkout (`a11y/checkout-focus-order.spec.ts`), for login, password
  recovery, personal sign-up, account profile, and account security
  (`a11y/auth-focus-order.spec.ts`), for the add-address dialog
  (`a11y/address-focus-order.spec.ts`), for the new-category dialog
  (`a11y/category-focus-order.spec.ts`), for the new-collection dialog
  (`a11y/collection-focus-order.spec.ts`), for the new-product page
  (`a11y/product-focus-order.spec.ts`), for the product edit page
  (`a11y/product-edit-focus-order.spec.ts`), for the variant matrix
  on that page (`a11y/product-variants-focus-order.spec.ts`), for the
  new-warehouse dialog (`a11y/warehouse-focus-order.spec.ts`), for the
  new-tax-category dialog (`a11y/tax-category-focus-order.spec.ts`), for the
  new-price-list dialog (`a11y/price-list-focus-order.spec.ts`), for the
  new-payment-term dialog (`a11y/payment-term-focus-order.spec.ts`), for the
  new-coupon dialog (`a11y/coupon-focus-order.spec.ts`), for the new-banner
  dialog (`a11y/banner-focus-order.spec.ts`), for the new-campaign dialog
  (`a11y/campaign-focus-order.spec.ts`), for the new-company dialog
  (`a11y/company-focus-order.spec.ts`), for the new-segment dialog
  (`a11y/segment-focus-order.spec.ts`), for the add-tax-rate dialog
  (`a11y/tax-rate-focus-order.spec.ts`), for the new-shipping-zone dialog
  (`a11y/shipping-zone-focus-order.spec.ts`), for the new-shipping-method
  dialog (`a11y/shipping-method-focus-order.spec.ts`), for the
  new-shipping-rate dialog (`a11y/shipping-rate-focus-order.spec.ts`), for
  the staff role dialog (`a11y/staff-role-focus-order.spec.ts`), for the
  translation editor (`a11y/translation-focus-order.spec.ts`), for the
  inventory adjust, restock, and transfer dialogs
  (`a11y/inventory-adjust-focus-order.spec.ts`,
  `a11y/inventory-restock-focus-order.spec.ts`,
  `a11y/inventory-transfer-focus-order.spec.ts`), for the issue-gift-card
  dialog (`a11y/gift-card-issue-focus-order.spec.ts`), for the new-quote
  page (`a11y/quote-focus-order.spec.ts`), for the new-draft-order page
  (`a11y/draft-order-focus-order.spec.ts`), for the CMS new-page dialog
  (`a11y/cms-page-focus-order.spec.ts`), for the CMS page editor
  (`a11y/cms-editor-focus-order.spec.ts`), for the add-section dialog
  (`a11y/cms-add-section-focus-order.spec.ts`), for the publish-page dialog
  (`a11y/cms-publish-focus-order.spec.ts`), for version history
  (`a11y/cms-history-focus-order.spec.ts`), for the settings page
  (`a11y/settings-focus-order.spec.ts`), for the customer detail page
  (`a11y/customer-detail-focus-order.spec.ts`), for the reports page
  (`a11y/reports-focus-order.spec.ts`), and for the audit log page
  (`a11y/audit-log-focus-order.spec.ts`). Review moderation, gift-card
  edit and adjust, quote detail, draft-order detail, order refunds, return
  detail, and the audit payload dialog still have no focus-sequence spec
  because the demo seed has no row that opens them. **320px reflow**
  (WCAG 1.4.10) is covered by
  `a11y/reflow.spec.ts` on home, products, cart, checkout, login, and the
  customer account routes (overview, profile, orders, addresses, security,
  wishlist).

## Performance / Core Web Vitals

`npm run cwv` (`scripts/measure-cwv.ts`) records **lab** LCP, INP, and CLS
for the storefront pages this README already names: home, products, a
product, cart, checkout, login, the collection page, account, and account
orders. Cart and checkout get one localStorage line so the measured page is
the filled cart and the checkout form, not the empty state.

| Metric | What the script records |
|---|---|
| **LCP** | Largest Contentful Paint (`largest-contentful-paint`), read before the click |
| **INP** | Event Timing duration of one click — the cookie banner's "Accept all", or Tab if that button is not there. One interaction, not the field p98. Not Lighthouse Total Blocking Time. A click shorter than 16ms is below Chrome's Event Timing threshold and is reported as `<16` |
| **CLS** | Sum of `layout-shift` entries with no recent input, from navigation until shortly after that click |

This is not CrUX / field data, and it does not call a hosted auditor. No
GitHub secret, analytics id, or production URL. CPU and network are not
throttled. Public routes are warmed once (so a Vite cold compile is not
the LCP) and then measured in a fresh context (cold cache).

`nuxt dev` — the server `npm run e2e` starts — is slower than a production
build, and the script warms the account routes on that server so the Vite
compile is not their LCP. A production build has nothing to compile, so
those routes are measured on the first load. For a reading closer to a
built storefront, run `npm run build && npm run preview` and set
`CWV_BASE_URL` to that origin (`localhost`, the same host the refresh
cookie is issued for).

**Not part of Frontend CI.** A full Lighthouse pass per page is too slow
and too noisy for the `e2e` job, and these numbers move with the machine.
`npm run e2e` does not launch this script. It also does not fail on
Google's "good" cutoffs (LCP ≤ 2.5s, INP ≤ 200ms, CLS ≤ 0.1); those are
for reading the table. The process exits non-zero only when a route does
not render or LCP never arrives.

Same stack as the suite: backend up, `E2E_DB_URL` pointing at
`ecommerce_e2e`. The run registers a throwaway customer for the account
routes and deletes that user afterwards. Unless both `CWV_PRODUCT_SLUG`
and `CWV_COLLECTION_SLUG` are set, it also creates a product and a
collection as `KNOWN_ADMIN` and deletes those afterwards. Set both slugs
to measure an existing catalog instead of creating one.

```bash
E2E_DB_URL=postgresql://postgres:postgres@localhost:5433/ecommerce_e2e \
  npm run cwv
```

A JSON copy of the run is written to `playwright/.cwv/latest.json`
(gitignored).

## Flags / known issues

### Rate-limit accumulation across local runs

`/auth/login` is rate-limited at 5/15min per IP **and** per email. Each
`npm run e2e` does ~3 logins (login happy + lockout + refresh, on
distinct emails), so back-to-back runs used to trip the per-IP limit.

**Fixed (backend PR #147):** run the backend with the double-gated
kill-switch and the limiter becomes a true no-op:

```bash
ENVIRONMENT=development E2E_DISABLE_RATE_LIMIT=true ... uvicorn app.main:app
```

Both gates are required — the flag is ignored (with a startup warning)
outside `development`, so production can never lose rate limiting. CI's
backend containers set it (see `.github/workflows/test.yml`). If you run
the backend *without* the flag, the old advice applies: restart `uvicorn`
to reset the in-memory limiter (`memory://`).

### CI e2e stack (GitHub Actions)

The `e2e` job in `.github/workflows/test.yml` mirrors local docker-compose:

| Service | Image | Host port |
|---|---|---|
| Postgres 16 | GHA service `postgres:16` | 5432 |
| Meilisearch v1.12 | host-network `docker run` sidecar | 7700 |
| Backend | `ghcr.io/kasperone/ecommerce_store_backend:main` | 8000 (`--network host`) |

The backend container receives `MEILISEARCH_URL=http://localhost:7700` and a
throwaway `MEILISEARCH_MASTER_KEY` (same dev-only class as `E2E_SECRET_KEY`).
Each shard runs `python -m app.scripts.reindex_search` once after `/health`,
then Playwright with `MEILISEARCH_E2E_ENABLED=1` so `search/search.spec.ts`
runs without opt-in.

Local parity: `docker-compose up -d postgres meilisearch`, point uvicorn at
`MEILISEARCH_*`, export `MEILISEARCH_E2E_ENABLED=1` for the happy-path search
spec.

### Real-R2 gallery spec

`e2e/admin/product-gallery.spec.ts` drives the admin image gallery
against a real Cloudflare R2 dev bucket. It is opt-in.

**What's covered.** Upload via the drop-zone file input (two POSTs →
real R2), set-primary via UI click (PATCH `is_primary`), and an
API-driven delete that proves the gallery reactively re-renders when an
image disappears server-side. Alt-text, drag-reorder, and the
delete-popover *UI* flow are documented as known E2E gaps in the spec
file — they're covered by Vitest specs against the same Vue source
because driving Nuxt UI's UInput / `@formkit/drag-and-drop` /
UPopover from headless Playwright is unreliable.

**Opt-in flag.** `test.skip(!process.env.E2E_R2_ENABLED, ...)` gates the
whole describe block. Without `E2E_R2_ENABLED=1` the spec reports
skipped — CI runs the suite as-is and skips this file because R2 vars
aren't wired in.

**Required backend env.** The five `R2_*` vars must be set on the
uvicorn process (`R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`,
`R2_SECRET_ACCESS_KEY`, `R2_BUCKET_NAME`, `R2_PUBLIC_URL`). Dev creds
live in `ecommerce_store_backend/.env` (gitignored); bucket
`ecommerce-store-dev` has CORS restricted to `http://localhost:3000`.

**Fixtures.** Two 16×16 PNGs at `e2e/fixtures/images/gallery-{red,blue}.png`
are committed (~80 B each). Different solid colours so each upload
produces a distinct R2 key; 16×16 keeps Pillow's dimension-capture path
honest while staying tiny.

**Run only this spec.**

```bash
E2E_DB_URL=postgresql://postgres:postgres@localhost:5433/ecommerce_e2e \
E2E_R2_ENABLED=1 \
  npm run e2e -- e2e/admin/product-gallery.spec.ts
```

**Cleanup contract.** A `finally` block deletes every surviving image
via the backend's `DELETE /products/{id}/images/{imageId}` route (which
strips the R2 object) and then deletes the product. R2 keys live at
`products/<product_id>/<uuid>.<ext>`; orphans after a hard crash
(SIGKILL) are recoverable via the R2 dashboard. A scheduled scrubber
script is future work.

**CI.** Deferred. Wiring this in CI needs either a dedicated test
bucket plus GitHub secrets, or a moto sidecar in the backend image.
The env-flag skip is the contract until that decision lands.

## The four layers (which tool for which job)

| Layer | Invocation | Use for |
|---|---|---|
| **Playwright MCP** (browser server) | project-root `.mcp.json` (`@playwright/mcp`, pinned `0.0.79`) | Exploration, first-look at a new flow, multi-step discovery, payment-sandbox walkthroughs, visual CMS canvas, EN/PL parity, mobile-overflow audits |
| **Test agents** (`.claude/agents/`) | planner / generator / healer subagents (need a Claude Code session **in this repo**; they speak to `npx playwright run-test-mcp-server` via this repo's `.mcp.json`) | Turning a flow into a durable runner spec; debugging/repairing failing specs |
| **Agent CLI** (`npx @playwright/cli@0.1.18`) | `playwright-cli open/goto/snapshot/click/…` — artifacts to disk, ~4× cheaper than MCP | Routine "does this still render / does this button do X" verify passes |
| **Runner** (`npm run e2e`) | deterministic suite | CI, regression — **the source of truth** |

When any other layer and `npm run e2e` disagree (timing, isolation,
storage state), trust the runner.

**Pin both npx-invoked layers.** `@playwright/mcp` is pinned in `.mcp.json`;
quote `@playwright/cli@0.1.18` explicitly rather than letting npx float to
whatever the cache holds — an unpinned tool layer is the drift the MCP pin
exists to prevent.

### The two servers are not equivalent

`playwright-test` (the agents' server) is a **strict superset** of the
exploration server — 87 tools vs 46 on Playwright 1.62.1. Two consequences
that the layer table above hides:

- **The runner is drivable from a session.** `test_run` / `test_list` /
  `test_debug` are MCP tools; the runner is not a Bash-only layer.
- **Network mocking is already available**, with no extra capability flag:
  `browser_route` / `browser_unroute` / `browser_route_list`, plus
  `browser_network_state_set` for offline. Tracing and video capture too.

Re-survey the tool list after any version bump — `npx playwright init-agents
--loop=claude` regenerates the three agent definitions against the installed
runner, and it **overwrites this repo's `.mcp.json`**, dropping the `env`
block (`E2E_DB_URL`) and the `--headless -c playwright.config.ts` args. Restore
them after every regen or the agents run against a config that cannot reach pg.

### Test agents (planner → generator → healer)

Scaffolded via `npx playwright init-agents --loop=claude` (Playwright ≥1.55).
The three agent definitions live in `.claude/agents/` (committed — they carry
project conventions) and the **seed test** is `e2e/seed.spec.ts`: it encodes
boot, API-login + refresh-cookie auth, fixtures, and locator/code style, and
the generator copies it as the starting point of every generated spec.

- **Planner**: explores the live app, writes a Markdown plan under `specs/`.
- **Generator**: executes a plan step-by-step against the live app (so
  locators are verified, not hallucinated) and emits a `*.spec.ts`.
- **Healer**: runs failing specs, inspects the live UI, patches
  locators/waits. Point it at the failing subset only.

**Curate hard**: agents over-generate scenarios and can hallucinate
assertions. Keep the happy path + truly distinct edge cases; verify every
assertion encodes a real business rule before committing.

### Promotion ritual (verify → spec)

After MCP-verifying a **new money-path feature** (checkout, payments,
coupons, orders, quotes…), the close-out step is to promote that proof into
a runner spec: run the generator on the flow (or port the MCP transcript by
hand), land it as a small PR, runner-green. Verification must not evaporate.

## Authoring with Playwright MCP

Playwright MCP (`@playwright/mcp`, pinned in the project-root `.mcp.json`)
is wired into Claude Code for snapshot-driven exploration against the same
dev stack used here. **MCP is for exploration + debugging; the runner stays
the source of truth.** Ad-hoc verify screenshots belong under
`playwright/.mcp-output/<YYYY-MM-DD>-<feature>/` — never in the project root.
Save with the full path: bare filenames resolve against cwd and leak outside
the output dir (only the MCP server's `--output-dir` is pinned; the agent CLI
writes to cwd). The auto-dropped `page-*.yml` / `console-*.log` files in
`.mcp-output/` are throwaway — delete them at session close-out.

### Bring-up

1. Stack up per [Run](#run). `globalSetup` is idempotent — running any
   spec once seeds `KNOWN_USER` / `KNOWN_ADMIN` / `LOCKOUT_USER` /
   `REFRESH_USER` for the session.
2. In a Claude Code session at project root, the first message must name
   **"Playwright MCP"** explicitly (otherwise Claude has a documented
   fallback to `npx playwright` via Bash, which neither shares state nor
   benefits from the snapshot flow).

### Loop per flow

`browser_navigate` → `browser_wait_for { text }` to clear hydration →
`browser_snapshot` for refs → `browser_fill_form` / `browser_click`
keyed by `eN` ref → `browser_wait_for` post-action → assert via
`browser_verify_*`. Cross-check via `browser_network_requests`. Snapshot
once per material DOM change — chains of clicks/types should reuse refs
from the prior snapshot, not re-snapshot.

### Locator-style adaptation

MCP defaults to `getByRole('textbox', { name: 'Email' })` for inputs;
the codebase prefers `getByLabel(/email/i)` (more resilient to copy
edits). When porting an MCP-authored spec into the suite:

- inputs: `getByRole('textbox', { name: 'Email' })` → `getByLabel(/email/i)`
- disambiguation: `name: 'Password', exact: true` → `getByLabel(/^password$/i)`
- buttons: keep `getByRole('button', { name: /continue/i })` — just lowercase the regex

### Authenticated state

Log in via the form within the MCP session. `browser_cookie_list` then
shows `refresh_token` at `path=/api/v1/auth` (matches the auth-flow
contract). `playwright/.auth/user.json` from a prior run may be stale
(rotation/revocation since save) and the auth-plugin's boot
`/auth/refresh` will 401 — log in fresh instead of fighting it.

### Caveats

- The **exploration** server (`playwright`) runs in allowlist mode: ~20
  origins — `localhost:3000` / `:8000`, the PayU and Stripe sandbox hosts,
  hCaptcha and the R2 dev bucket. Anything else is denied. **Do not pair
  with `--blocked-origins=*`**: per `npx @playwright/mcp@latest --help`,
  *"Blocklist is evaluated before allowlist"*, so the wildcard nukes the
  allowlist and every navigate fails with `ERR_BLOCKED_BY_CLIENT`. Note the
  upstream caveat that the allowlist *"does not serve as a security boundary
  and does not affect redirects"* — it is a scoping tool, not a sandbox.
- ⚠️ **The allowlist does not apply to the agents' server.**
  `npx playwright run-test-mcp-server` accepts only `--headless`, `-c/--config`,
  `--host` and `--port` — there is **no `--allowed-origins` and no `--isolated`
  flag to give it**, and Playwright config has no origin-allowlist equivalent.
  So planner/generator/healer runs can navigate anywhere and keep a
  profile on disk. This is a structural limitation, not an oversight to fix in
  config: treat agent runs as unscoped and keep them pointed at the local
  stack by discipline.
- Page/console/network content surfaced through MCP flows to Anthropic's API.
  On the exploration server the allowlist bounds that to local fixtures plus
  the sandbox hosts above; **on the agents' server nothing bounds it.**
- End every session with `browser_close`. The exploration server's
  `--isolated` profile is in-memory but a hung Chromium can pin port 9222.
- `--timeout-settle=1000` (default 500 ms) is set on the exploration server to
  absorb this codebase's dominant flake class — a post-mutation re-render
  eating the next interaction. Raise it further before blaming a locator.
- Long-form setup + retro-validation findings live at
  `<project-root>/.claude/notes/plans/tooling/` and
  `<project-root>/.claude/notes/research/2026-05-10-playwright-mcp-setup.md`
  (project root is local-only; not in this repo).
