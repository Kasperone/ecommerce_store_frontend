/**
 * Lab Core Web Vitals for the storefront pages named in e2e/README.md.
 *
 * Records LCP, one-interaction INP (Event Timing), and CLS. Not CrUX, not
 * Lighthouse, and not part of `npm run e2e` or Frontend CI — a per-page
 * Lighthouse pass is too slow and too noisy for that job. See the
 * "Performance / Core Web Vitals" section of e2e/README.md.
 *
 *   E2E_DB_URL=postgresql://postgres:postgres@localhost:5433/ecommerce_e2e \
 *     npm run cwv
 */
import { mkdir, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium, type Browser, type BrowserContext, type Page } from '@playwright/test'
import { Client as PgClient } from 'pg'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const REPORT_PATH = join(ROOT, 'playwright', '.cwv', 'latest.json')
const READY_TIMEOUT_MS = 60_000
const BACKEND_URL = process.env.E2E_BACKEND_URL ?? 'http://localhost:8000'

interface PublicProduct {
  id: number
  slug: string
  name: string
  price_usd: number
  price_pln: number
  price_eur: number
  stock: number
}

interface CartSeed {
  productId: number
  variantId: null
  slug: string
  name: string
  imageUrl: null
  price_usd: number
  price_pln: number
  price_eur: number
  stock: number
  allowBackorder: false
  quantity: 1
}

interface RouteSpec {
  key: string
  path: string
  ready: 'heading' | 'product' | 'checkout'
  cart?: boolean
  authed?: boolean
}

interface TimedEvent {
  name: string
  duration: number
  interactionId: number
  startTime: number
}

interface CwvBuffer {
  lcp: number | null
  cls: number
  events: TimedEvent[]
}

interface Sample {
  key: string
  path: string
  lcp_ms: number | null
  inp_ms: number | null
  /** True when the click produced no Event Timing entry (under Chrome's 16ms floor). */
  inp_below_threshold: boolean
  cls: number | null
  interaction: string | null
  error: string | null
}

interface Report {
  measured_at: string
  base_url: string
  server: 'nuxt-dev' | 'production-build'
  lab: true
  field_data: false
  throttling: 'none'
  cache: string
  lcp: 'largest-contentful-paint, read before the scripted interaction'
  inp: 'Event Timing duration of one click; not field p98 INP and not Lighthouse TBT'
  cls: 'layout-shift entries without recent input, until shortly after the click'
  routes: Sample[]
}

function routesFor(productSlug: string, collectionSlug: string): RouteSpec[] {
  // The pages e2e/README.md already treats as the storefront surface:
  // pl-parity (home, products, a product, cart, login, account, account
  // orders), plus checkout and the collection page from the smoke set.
  return [
    { key: 'home', path: '/', ready: 'heading' },
    { key: 'products', path: '/products', ready: 'heading' },
    { key: 'product', path: `/products/${productSlug}`, ready: 'product' },
    { key: 'cart', path: '/cart', ready: 'heading', cart: true },
    { key: 'checkout', path: '/checkout', ready: 'checkout', cart: true },
    { key: 'login', path: '/login', ready: 'heading' },
    { key: 'collection', path: `/collections/${collectionSlug}`, ready: 'heading' },
    { key: 'account', path: '/account', ready: 'heading', authed: true },
    { key: 'account-orders', path: '/account/orders', ready: 'heading', authed: true },
  ]
}

function sleep(ms: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, ms))
}

function pathnameOf(url: string): string {
  const path = new URL(url).pathname.replace(/\/$/, '')
  return path === '' ? '/' : path
}

function installObservers(): void {
  const w = window as Window & { __cwv?: CwvBuffer }
  const buf: CwvBuffer = { lcp: null, cls: 0, events: [] }
  w.__cwv = buf

  try {
    const lcpObserver = new PerformanceObserver((list) => {
      const entries = list.getEntries()
      const last = entries[entries.length - 1]
      if (last) buf.lcp = last.startTime
    })
    lcpObserver.observe({ type: 'largest-contentful-paint', buffered: true })
  }
  catch {
    // Browser builds without this entry type leave LCP null and the run fails.
  }

  try {
    const clsObserver = new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) {
        const shift = entry as PerformanceEntry & { value?: number, hadRecentInput?: boolean }
        if (!shift.hadRecentInput && typeof shift.value === 'number') buf.cls += shift.value
      }
    })
    clsObserver.observe({ type: 'layout-shift', buffered: true })
  }
  catch {
    // Same as LCP: a missing entry type shows up as a null metric.
  }

  try {
    const eventObserver = new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) {
        const timed = entry as PerformanceEntry & {
          duration: number
          interactionId?: number
          startTime: number
        }
        if (timed.interactionId) {
          buf.events.push({
            name: timed.name,
            duration: timed.duration,
            interactionId: timed.interactionId,
            startTime: timed.startTime,
          })
        }
      }
    })
    // Chrome does not report interactions shorter than 16ms.
    eventObserver.observe({
      type: 'event',
      buffered: true,
      durationThreshold: 16,
    } as PerformanceObserverInit)
  }
  catch {
    // INP then stays null and is reported as unavailable.
  }
}

function seedCart(item: CartSeed): void {
  localStorage.setItem('cart', JSON.stringify([item]))
}

async function readBuffer(page: Page): Promise<CwvBuffer | null> {
  return page.evaluate(() => {
    const buf = (window as Window & { __cwv?: CwvBuffer }).__cwv
    if (!buf) return null
    return { lcp: buf.lcp, cls: buf.cls, events: buf.events.slice() }
  })
}

async function settleLcp(page: Page): Promise<number> {
  const deadline = Date.now() + 10_000
  let last: number | null = null
  let stableFor = 0
  while (Date.now() < deadline) {
    const buf = await readBuffer(page)
    const lcp = buf?.lcp ?? null
    if (lcp !== null && lcp === last) {
      stableFor += 100
      if (stableFor >= 500) return lcp
    }
    else {
      last = lcp
      stableFor = 0
    }
    await sleep(100)
  }
  if (last === null) throw new Error('no largest-contentful-paint entry')
  return last
}

function worstInteraction(events: TimedEvent[]): number | null {
  if (events.length === 0) return null
  const byId = new Map<number, number>()
  for (const event of events) {
    const prev = byId.get(event.interactionId) ?? 0
    if (event.duration > prev) byId.set(event.interactionId, event.duration)
  }
  let worst = 0
  for (const duration of byId.values()) {
    if (duration > worst) worst = duration
  }
  return worst
}

async function waitForInteraction(page: Page, mark: number): Promise<TimedEvent[]> {
  const deadline = Date.now() + 2_000
  let events: TimedEvent[] = []
  while (Date.now() < deadline) {
    const buf = await readBuffer(page)
    events = (buf?.events ?? []).filter(event => event.startTime >= mark - 5)
    if (events.length > 0) {
      // One more beat so the duration can include the next paint.
      await sleep(100)
      const again = await readBuffer(page)
      return (again?.events ?? []).filter(event => event.startTime >= mark - 5)
    }
    await sleep(50)
  }
  return events
}

function cookieForHost<T extends { domain: string }>(baseUrl: string, cookie: T): T {
  // The e2e cookie parser pins domain to `localhost`. A base URL on
  // 127.0.0.1 would otherwise never send the cookie, and /account redirects
  // to /login. Match the host we actually navigate to.
  return { ...cookie, domain: new URL(baseUrl).hostname }
}

async function openContext(
  browser: Browser,
  baseURL: string,
  cart: CartSeed | null,
  cookie: Parameters<BrowserContext['addCookies']>[0][number] | null,
): Promise<BrowserContext> {
  const context = await browser.newContext({
    baseURL,
    locale: 'en-US',
    viewport: { width: 1280, height: 720 },
  })
  context.setDefaultTimeout(READY_TIMEOUT_MS)
  context.setDefaultNavigationTimeout(READY_TIMEOUT_MS)
  await context.addInitScript(installObservers)
  if (cart) await context.addInitScript(seedCart, cart)
  if (cookie) await context.addCookies([cookie])
  return context
}

async function waitReady(page: Page, route: RouteSpec, productName: string): Promise<void> {
  if (route.ready === 'checkout') {
    await page.getByTestId('guest-email').waitFor({ state: 'visible' })
    return
  }
  if (route.ready === 'product') {
    await page.getByRole('heading', { name: productName }).waitFor({ state: 'visible' })
    return
  }
  await page.getByRole('heading').first().waitFor({ state: 'visible' })
}

function assertPath(page: Page, route: RouteSpec): void {
  const actual = pathnameOf(page.url())
  const expected = pathnameOf(new URL(route.path, 'http://localhost').href)
  if (actual !== expected) {
    throw new Error(`${route.path} redirected to ${page.url()}`)
  }
}

async function interact(page: Page): Promise<string> {
  const accept = page.getByRole('button', { name: /^accept all$/i })
  if (await accept.isVisible().catch(() => false)) {
    await accept.click({ timeout: 10_000, noWaitAfter: true })
    return 'cookie banner Accept all'
  }
  // Tab moves focus and counts as a key interaction without activating a link.
  await page.keyboard.press('Tab')
  return 'Tab (cookie banner was not shown)'
}

async function measureRoute(
  browser: Browser,
  baseURL: string,
  route: RouteSpec,
  productName: string,
  cart: CartSeed | null,
  cookie: Parameters<BrowserContext['addCookies']>[0][number] | null,
): Promise<Sample> {
  const blank: Sample = {
    key: route.key,
    path: route.path,
    lcp_ms: null,
    inp_ms: null,
    inp_below_threshold: false,
    cls: null,
    interaction: null,
    error: null,
  }
  const context = await openContext(browser, baseURL, route.cart ? cart : null, cookie)
  try {
    const page = await context.newPage()
    const response = await page.goto(route.path, { waitUntil: 'load' })
    if (response && response.status() >= 400) {
      throw new Error(`HTTP ${response.status()}`)
    }
    await waitReady(page, route, productName)
    assertPath(page, route)

    const accept = page.getByRole('button', { name: /^accept all$/i })
    await accept.waitFor({ state: 'visible', timeout: 15_000 }).catch(() => {})

    const lcp = await settleLcp(page)
    const mark = await page.evaluate(() => {
      const w = window as Window & { __cwv?: { mark?: number } }
      const now = performance.now()
      if (w.__cwv) w.__cwv.mark = now
      return now
    })
    const interaction = await interact(page)
    const events = await waitForInteraction(page, mark)
    const inp = worstInteraction(events)
    // Shifts caused by the click itself are excluded (`hadRecentInput`).
    await sleep(300)
    const after = await readBuffer(page)
    assertPath(page, route)

    return {
      ...blank,
      lcp_ms: lcp,
      inp_ms: inp,
      inp_below_threshold: inp === null,
      cls: after?.cls ?? null,
      interaction,
    }
  }
  catch (error) {
    return {
      ...blank,
      error: error instanceof Error ? error.message : String(error),
    }
  }
  finally {
    await context.close()
  }
}

async function warmup(
  browser: Browser,
  baseURL: string,
  route: RouteSpec,
  productName: string,
  cart: CartSeed | null,
  cookie: Parameters<BrowserContext['addCookies']>[0][number] | null,
): Promise<void> {
  const context = await openContext(browser, baseURL, route.cart ? cart : null, cookie)
  try {
    const page = await context.newPage()
    await page.goto(route.path, { waitUntil: 'load' })
    await waitReady(page, route, productName)
  }
  finally {
    await context.close()
  }
}

interface ProductJson {
  id: number
  slug: string
  name: string
  price_usd: number | string
  price_pln: number | string
  price_eur: number | string
  stock: number | string
}

function asProduct(body: ProductJson): PublicProduct {
  const product: PublicProduct = {
    id: Number(body.id),
    slug: body.slug,
    name: body.name,
    price_usd: Number(body.price_usd),
    price_pln: Number(body.price_pln),
    price_eur: Number(body.price_eur),
    stock: Number(body.stock),
  }
  if (!Number.isFinite(product.id) || !Number.isFinite(product.price_usd)) {
    throw new Error(`product ${body.slug} is missing id or price_usd`)
  }
  return product
}

async function fetchProduct(slug: string): Promise<PublicProduct> {
  const res = await fetch(`${BACKEND_URL}/api/v1/products/slug/${encodeURIComponent(slug)}`)
  if (!res.ok) {
    throw new Error(`GET product ${slug} failed: ${res.status} ${await res.text()}`)
  }
  return asProduct(await res.json() as ProductJson)
}

async function assertCollection(slug: string): Promise<void> {
  const res = await fetch(`${BACKEND_URL}/api/v1/collections/slug/${encodeURIComponent(slug)}`)
  if (!res.ok) {
    throw new Error(`GET collection ${slug} failed: ${res.status} ${await res.text()}`)
  }
}

function cartFrom(product: PublicProduct): CartSeed {
  return {
    productId: product.id,
    variantId: null,
    slug: product.slug,
    name: product.name,
    imageUrl: null,
    price_usd: product.price_usd,
    price_pln: product.price_pln,
    price_eur: product.price_eur,
    stock: product.stock,
    allowBackorder: false,
    quantity: 1,
  }
}

async function deleteCustomer(email: string): Promise<void> {
  const dbUrl = process.env.E2E_DB_URL
  if (!dbUrl) return
  const client = new PgClient({ connectionString: dbUrl })
  await client.connect()
  try {
    const found = await client.query<{ id: number }>(
      'SELECT id FROM users WHERE email = $1',
      [email],
    )
    const id = found.rows[0]?.id
    if (!id) return
    const tables = [
      'refresh_tokens',
      'verification_tokens',
      'cookie_consents',
      'user_consents',
      'addresses',
      'wishlist_items',
      'saved_carts',
    ]
    for (const table of tables) {
      await client.query(`DELETE FROM ${table} WHERE user_id = $1`, [id])
    }
    await client.query('DELETE FROM users WHERE id = $1', [id])
  }
  finally {
    await client.end()
  }
}

function printReport(report: Report): void {
  const serverLabel = report.server === 'nuxt-dev'
    ? 'nuxt dev (Vite) — slower than a production build'
    : 'production build (nuxt preview or a built server)'
  console.log('')
  console.log('Core Web Vitals — lab data, not field CrUX')
  console.log(`  base:       ${report.base_url}`)
  console.log(`  server:     ${serverLabel}`)
  console.log('  throttling: none')
  console.log(`  cache:      ${report.cache}`)
  console.log('  INP:        one Event Timing click, not the field p98')
  console.log('  cutoffs:    LCP ≤ 2500 ms, INP ≤ 200 ms, CLS ≤ 0.1 (not enforced)')
  console.log('')
  console.log('route             lcp_ms   inp_ms      cls')
  for (const sample of report.routes) {
    const lcp = sample.lcp_ms === null ? '     —' : Math.round(sample.lcp_ms).toString().padStart(6)
    const inp = sample.inp_ms === null
      ? (sample.inp_below_threshold ? '   <16' : '     —')
      : Math.round(sample.inp_ms).toString().padStart(6)
    const cls = sample.cls === null ? '      —' : sample.cls.toFixed(3).padStart(8)
    const suffix = sample.error ? `  ERROR ${sample.error}` : ''
    console.log(`${sample.key.padEnd(16)} ${lcp} ${inp} ${cls}${suffix}`)
  }
  console.log('')
  console.log(`wrote ${REPORT_PATH}`)
}

async function probe(baseUrl: string): Promise<'nuxt-dev' | 'production-build'> {
  let res: Response
  try {
    res = await fetch(baseUrl, { redirect: 'follow' })
  }
  catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    throw new Error(
      `storefront at ${baseUrl} is not up (${message}). Start it the same way as `
      + 'npm run e2e, or point CWV_BASE_URL at `nuxt preview`.',
    )
  }
  if (!res.ok) throw new Error(`storefront at ${baseUrl} returned HTTP ${res.status}`)
  const html = await res.text()
  return html.includes('/_nuxt/@vite/client') ? 'nuxt-dev' : 'production-build'
}

async function main(): Promise<number> {
  const dbUrl = process.env.E2E_DB_URL
  if (!dbUrl) {
    console.error(
      'E2E_DB_URL must be set (Postgres connection string for ecommerce_e2e).\n'
      + 'See e2e/README.md, "Performance / Core Web Vitals".',
    )
    return 1
  }

  const baseUrl = (process.env.CWV_BASE_URL ?? 'http://localhost:3000').replace(/\/$/, '')
  const productSlugEnv = process.env.CWV_PRODUCT_SLUG?.trim() || ''
  const collectionSlugEnv = process.env.CWV_COLLECTION_SLUG?.trim() || ''
  if ((productSlugEnv === '') !== (collectionSlugEnv === '')) {
    console.error('Set both CWV_PRODUCT_SLUG and CWV_COLLECTION_SLUG, or neither.')
    return 1
  }

  const server = await probe(baseUrl)
  const { ApiClient } = await import('../e2e/fixtures/apiClient.ts')
  const { KNOWN_ADMIN, randomEphemeralUser } = await import('../e2e/fixtures/testUser.ts')

  const api = await ApiClient.create()
  let customerEmail: string | null = null
  let createdProductId: number | null = null
  let createdCollectionId: number | null = null
  let adminToken = ''

  try {
    let product: PublicProduct
    let collectionSlug: string

    if (productSlugEnv && collectionSlugEnv) {
      product = await fetchProduct(productSlugEnv)
      await assertCollection(collectionSlugEnv)
      collectionSlug = collectionSlugEnv
    }
    else {
      if (!(await api.userExists(KNOWN_ADMIN.email))) {
        await api.register(KNOWN_ADMIN)
      }
      await api.markVerified(KNOWN_ADMIN.email)
      await api.promoteAdmin(KNOWN_ADMIN.email)
      adminToken = (await api.loginViaApi(KNOWN_ADMIN.email, KNOWN_ADMIN.password)).accessToken

      const slug = `e2e-cwv-${Date.now()}`
      const created = await api.createProduct(adminToken, {
        name: 'E2E CWV Widget',
        slug,
        price_usd: 19.99,
        price_pln: 79.99,
        price_eur: 18.99,
        stock: 25,
      })
      createdProductId = created.id
      product = await fetchProduct(slug)

      collectionSlug = `e2e-cwv-col-${Date.now()}`
      const collection = await api.createCollection(adminToken, {
        name: 'E2E CWV Collection',
        slug: collectionSlug,
      })
      createdCollectionId = collection.id
      await api.setCollectionProducts(adminToken, collection.id, [product.id])
    }

    const customer = randomEphemeralUser()
    customerEmail = customer.email
    await api.register(customer)
    await api.markVerified(customer.email)

    const cart = cartFrom(product)
    const routeList = routesFor(product.slug, collectionSlug)
    const browser = await chromium.launch({ headless: true })
    const samples: Sample[] = []

    try {
      for (const route of routeList) {
        if (route.authed) continue
        await warmup(browser, baseUrl, route, product.name, cart, null)
      }
      // `nuxt dev` compiles a route on first hit. Warm the account pages too so
      // that compile is not their LCP. One context: the first navigation
      // rotates the refresh cookie and the same context keeps the replacement.
      // A production build has nothing to compile, so those routes are
      // measured on the first load (also stays clear of the login rate limit).
      if (server === 'nuxt-dev') {
        const warmupCookie = cookieForHost(
          baseUrl,
          (await api.loginViaApi(customer.email, customer.password)).refreshCookie,
        )
        const authed = await openContext(browser, baseUrl, null, warmupCookie)
        try {
          const page = await authed.newPage()
          for (const route of routeList) {
            if (!route.authed) continue
            await page.goto(route.path, { waitUntil: 'load' })
            await waitReady(page, route, product.name)
            assertPath(page, route)
          }
        }
        finally {
          await authed.close()
        }
      }

      for (const route of routeList) {
        let cookie = null
        if (route.authed) {
          const loggedIn = await api.loginViaApi(customer.email, customer.password)
          cookie = cookieForHost(baseUrl, loggedIn.refreshCookie)
        }
        const sample = await measureRoute(
          browser,
          baseUrl,
          route,
          product.name,
          cart,
          cookie,
        )
        samples.push(sample)
        const inpLabel = sample.inp_ms === null
          ? (sample.inp_below_threshold ? '<16' : '—')
          : `${Math.round(sample.inp_ms)}ms`
        console.log(
          `${sample.key}: LCP ${sample.lcp_ms === null ? '—' : `${Math.round(sample.lcp_ms)}ms`}`
          + `  INP ${inpLabel}`
          + `  CLS ${sample.cls === null ? '—' : sample.cls.toFixed(3)}`
          + (sample.error ? `  ERROR ${sample.error}` : ''),
        )
      }
    }
    finally {
      await browser.close()
    }

    const report: Report = {
      measured_at: new Date().toISOString(),
      base_url: baseUrl,
      server,
      lab: true,
      field_data: false,
      throttling: 'none',
      cache: server === 'nuxt-dev'
        ? 'cold browser context after one warmup navigation'
        : 'cold browser context; public routes warmed once, account routes on first load',
      lcp: 'largest-contentful-paint, read before the scripted interaction',
      inp: 'Event Timing duration of one click; not field p98 INP and not Lighthouse TBT',
      cls: 'layout-shift entries without recent input, until shortly after the click',
      routes: samples,
    }
    await mkdir(dirname(REPORT_PATH), { recursive: true })
    await writeFile(REPORT_PATH, `${JSON.stringify(report, null, 2)}\n`)
    printReport(report)

    const failed = samples.some(sample => sample.error !== null || sample.lcp_ms === null)
    return failed ? 1 : 0
  }
  finally {
    if (createdCollectionId && adminToken) {
      await api.deleteCollection(adminToken, createdCollectionId).catch(() => {})
    }
    if (createdProductId && adminToken) {
      await api.deleteProduct(adminToken, createdProductId).catch(() => {})
    }
    if (customerEmail) await deleteCustomer(customerEmail).catch(() => {})
    await api.dispose()
  }
}

const code = await main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error)
  return 1
})
process.exit(code)
