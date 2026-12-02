// WCAG 1.4.10 Reflow — at 320 CSS px width, storefront content must not require
// horizontal scrolling. Axe page sweeps do not cover zoom/reflow; this spec is
// the guardrail (see plans/a11y pending closeout item 7).
import { expect, test, type Page } from '@playwright/test'
import { ApiClient } from '../fixtures/apiClient'
import { KNOWN_ADMIN, randomEphemeralUser, type TestUser } from '../fixtures/testUser'
import { assertNoHorizontalOverflow } from '../helpers/reflow'

test.use({
  storageState: { cookies: [], origins: [] },
  viewport: { width: 320, height: 800 },
})
test.setTimeout(120_000)

const LONG_USER_AGENT
  = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4.1 Safari/605.1.15 E2EReflowLongUserAgent'

type CartSeedItem = {
  productId: number
  variantId: null
  slug: string
  name: string
  imageUrl: null
  price_usd: number
  price_pln: number
  price_eur: number
  stock: number
  allowBackorder: boolean
  quantity: number
}

test.describe('Storefront reflow at 320px', () => {
  let cartItem: CartSeedItem
  let productId: number | null = null
  let adminToken = ''
  let customer: TestUser

  test.beforeAll(async () => {
    const api = await ApiClient.create()
    const runId = Date.now()
    const admin = await api.loginViaApi(KNOWN_ADMIN.email, KNOWN_ADMIN.password)
    adminToken = admin.accessToken

    const slug = `e2e-reflow-${runId}`
    const product = await api.createProduct(adminToken, {
      name: 'E2E Reflow Widget',
      slug,
      price_usd: 40,
      price_pln: 160,
      price_eur: 36,
      stock: 5,
    })
    productId = product.id

    cartItem = {
      productId: product.id,
      variantId: null,
      slug,
      name: 'E2E Reflow Widget',
      imageUrl: null,
      price_usd: 40,
      price_pln: 160,
      price_eur: 36,
      stock: 5,
      allowBackorder: false,
      quantity: 1,
    }

    // Customer session for /account/* — admins are redirected to /admin by the
    // user middleware, so KNOWN_ADMIN cannot open these routes.
    customer = randomEphemeralUser()
    await api.register(customer)
    await api.markVerified(customer.email)
  })

  test.afterAll(async () => {
    if (productId && adminToken) {
      const api = await ApiClient.create()
      await api.deleteProduct(adminToken, productId).catch(() => {})
    }
  })

  async function seedCart(page: Page) {
    await page.addInitScript((item: CartSeedItem) => {
      localStorage.setItem('cart', JSON.stringify([item]))
    }, cartItem)
  }

  /** Mint a fresh refresh cookie — tokens rotate on every /auth/refresh boot. */
  async function asCustomer(page: Page) {
    const api = await ApiClient.create()
    try {
      const { refreshCookie } = await api.loginViaApi(customer.email, customer.password)
      await page.context().addCookies([refreshCookie])
    }
    finally {
      await api.dispose()
    }
  }

  test('home has no horizontal overflow @smoke', async ({ page }) => {
    await page.goto('/')
    await expect(page.getByRole('heading').first()).toBeVisible({ timeout: 60_000 })
    await assertNoHorizontalOverflow(page)
  })

  test('products catalog has no horizontal overflow @smoke', async ({ page }) => {
    await page.goto('/products')
    await expect(page.getByRole('heading').first()).toBeVisible({ timeout: 60_000 })
    await assertNoHorizontalOverflow(page)
  })

  test('cart with item has no horizontal overflow @smoke', async ({ page }) => {
    await seedCart(page)
    await page.goto('/cart')
    await expect(page.getByRole('heading').first()).toBeVisible({ timeout: 60_000 })
    await assertNoHorizontalOverflow(page)
  })

  test('checkout with item has no horizontal overflow @smoke', async ({ page }) => {
    const api = await ApiClient.create()
    await api.ensureShippingFixture(adminToken, {
      methodName: 'E2E Standard',
      countryCodes: ['US'],
      rates: [{ currency: 'USD', amount: 10 }],
    })

    await seedCart(page)
    await expect(async () => {
      await page.goto('/checkout')
      await expect(page.getByTestId('guest-email')).toBeVisible({ timeout: 5_000 })
    }).toPass({ timeout: 30_000 })
    await assertNoHorizontalOverflow(page)
  })

  test('login has no horizontal overflow @smoke', async ({ page }) => {
    await page.goto('/login')
    await expect(page.getByRole('heading').first()).toBeVisible({ timeout: 60_000 })
    await assertNoHorizontalOverflow(page)
  })

  test('account overview has no horizontal overflow @smoke', async ({ page }) => {
    await asCustomer(page)
    await page.goto('/account')
    await expect(page.getByRole('heading').first()).toBeVisible({ timeout: 60_000 })
    await assertNoHorizontalOverflow(page)
  })

  test('account profile has no horizontal overflow @smoke', async ({ page }) => {
    await asCustomer(page)
    await page.goto('/account/profile')
    // Heading paints from SSR; wait for the form field that fills after /auth/me.
    await expect(page.getByLabel('First name')).toBeVisible({ timeout: 60_000 })
    await assertNoHorizontalOverflow(page)
  })

  test('account orders has no horizontal overflow @smoke', async ({ page }) => {
    await asCustomer(page)
    await page.goto('/account/orders')
    await expect(page.getByRole('heading').first()).toBeVisible({ timeout: 60_000 })
    await assertNoHorizontalOverflow(page)
  })

  test('account addresses has no horizontal overflow @smoke', async ({ page }) => {
    await asCustomer(page)
    await page.goto('/account/addresses')
    await expect(page.getByRole('heading').first()).toBeVisible({ timeout: 60_000 })
    await assertNoHorizontalOverflow(page)
  })

  test('account security has no horizontal overflow @smoke', async ({ page }) => {
    // A second session with a realistic, long user agent: the device cell is
    // the widest content in the sessions table.
    const api = await ApiClient.create()
    try {
      await api.loginViaApi(customer.email, customer.password, LONG_USER_AGENT)
    }
    finally {
      await api.dispose()
    }
    await asCustomer(page)
    await page.goto('/account/security')
    // Heading paints from SSR before the client-gated sessions query resolves.
    // Wait for both rows so the table is fully laid out before measuring.
    const rows = page.locator('.c-sessions-table tbody tr:not(:has(td[colspan]))')
    await expect.poll(() => rows.count(), { timeout: 60_000 }).toBeGreaterThanOrEqual(2)
    await assertNoHorizontalOverflow(page)
  })

  test('account wishlist has no horizontal overflow @smoke', async ({ page }) => {
    await asCustomer(page)
    await page.goto('/account/wishlist')
    await expect(page.getByRole('heading').first()).toBeVisible({ timeout: 60_000 })
    await assertNoHorizontalOverflow(page)
  })
})
