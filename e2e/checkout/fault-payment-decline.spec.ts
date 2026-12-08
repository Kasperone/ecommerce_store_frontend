// Fault injection: PayU and Stripe refuse to start a hosted payment.
//
// Distinct from the other checkout faults. fault-order-create and
// fault-offline fail the order POST, so no order exists. Here the order is
// placed for real and stays pending — the failure is the provider call the
// success page and the order page make when the shopper clicks PayU or
// Stripe (`POST /payments/payu/orders/{id}` and
// `POST /payments/stripe/checkout/{id}`). The backend surfaces that as
// 502 `{ detail: "Payment provider error — please try again." }`, and
// PaymentMethods renders it inline instead of leaving the shop.
//
// The gateway itself is never contacted. page.route answers those two POSTs
// with the provider-error body, and any later hop to a PayU or Stripe
// hosted page is aborted. There is no live charge and no positive-control
// retry against the real provider: a second, unmocked click would open a
// sandbox session. The attempt counters are the proof the buttons reached
// the network.
//
// Pay from the account order, not the success page. Both render
// CheckoutPaymentMethods, but the success page reads an in-memory order that
// a cold /checkout/success compile can drop (see checkout.spec.ts). The
// pending order page loads the order from the API, which is also where
// Stripe sends the shopper on cancel.
import { test, expect, type Route } from '@playwright/test'
import { ApiClient } from '../fixtures/apiClient'
import { KNOWN_ADMIN, randomEphemeralUser } from '../fixtures/testUser'

test.use({ storageState: { cookies: [], origins: [] } })

// Checkout plus the order page, each paying a cold Vite compile.
test.setTimeout(180_000)

const PROVIDER_ERROR = 'Payment provider error — please try again.'

test.describe('Checkout payment provider failure', () => {
  test('PayU and Stripe declines leave the order unpaid and show the error', async ({ page }) => {
    const api = await ApiClient.create()
    const runId = Date.now()
    const user = randomEphemeralUser()
    let adminToken = ''
    let productId: number | null = null
    let payuAttempts = 0
    let stripeAttempts = 0
    let hostedCheckoutAttempts = 0

    try {
      const admin = await api.loginViaApi(KNOWN_ADMIN.email, KNOWN_ADMIN.password)
      adminToken = admin.accessToken
      const slug = `e2e-pay-decline-${runId}`
      const product = await api.createProduct(adminToken, {
        name: 'E2E Decline Widget',
        slug,
        price_usd: 100,
        price_pln: 400,
        price_eur: 90,
        stock: 5,
      })
      productId = product.id
      await api.ensureShippingFixture(adminToken, {
        methodName: 'E2E Standard',
        countryCodes: ['US'],
        rates: [{ currency: 'USD', amount: 10 }],
      })

      await api.register(user)
      await api.markVerified(user.email)
      const { accessToken, refreshCookie } = await api.loginViaApi(user.email, user.password)
      await page.context().addCookies([refreshCookie])

      // Fail the provider-start calls. Continue everything else (the order
      // page also GETs the order under /api/v1).
      const decline = (counter: () => void) => async (route: Route) => {
        if (route.request().method() !== 'POST') return route.continue()
        counter()
        await route.fulfill({
          status: 502,
          contentType: 'application/json',
          body: JSON.stringify({ detail: PROVIDER_ERROR }),
        })
      }
      await page.route(/\/api\/v1\/payments\/payu\/orders\/\d+/, decline(() => {
        payuAttempts += 1
      }))
      await page.route(/\/api\/v1\/payments\/stripe\/checkout\/\d+/, decline(() => {
        stripeAttempts += 1
      }))
      // Wallet confirm would create a PaymentIntent. Refuse that too so a
      // rendered wallet cannot reach Stripe. This spec does not click it.
      await page.route(/\/api\/v1\/payments\/stripe\/payment-intent\/\d+/, decline(() => {}))
      // Safety net: a missed mock must not open a hosted payment page.
      await page.route(/https:\/\/([^/]+\.)?(payu\.com|checkout\.stripe\.com|api\.stripe\.com)\//, async (route) => {
        hostedCheckoutAttempts += 1
        await route.abort()
      })

      await page.goto(`/products/${slug}`)
      await expect(page.getByRole('heading', { name: 'E2E Decline Widget' })).toBeVisible()
      await expect(async () => {
        await page.getByRole('button', { name: 'Add to Cart' }).first().click()
        await expect(
          page.getByRole('dialog').getByText('E2E Decline Widget'),
        ).toBeVisible({ timeout: 2_000 })
      }).toPass({ timeout: 20_000 })

      await page.goto('/checkout')
      const address = page.getByLabel('Address', { exact: true })
      await expect(address).toBeVisible()
      await address.fill('123 Main St')
      await page.getByLabel('City', { exact: true }).fill('New York')
      await page.getByLabel('Postal code', { exact: true }).fill('10001')
      await page.getByLabel('Country', { exact: true }).click()
      await page.getByRole('option', { name: 'United States' }).click()

      await expect(page.getByText('E2E Standard').first()).toBeVisible()
      const placeOrder = page.getByRole('button', { name: 'Place order' })
      await expect(placeOrder).toBeEnabled()
      await placeOrder.click()

      await expect(page).toHaveURL(/\/checkout\/success/, { timeout: 30_000 })
      await expect(page.getByRole('heading', { name: 'Order placed!' }))
        .toBeVisible({ timeout: 30_000 })

      const orders = await api.listOrders(accessToken)
      expect(orders).toHaveLength(1)
      const created = await api.getOrder(accessToken, orders[0]!.id)
      expect(created.status).toBe('pending')
      expect(created.payment_method ?? null).toBeNull()
      expect(created.amount_due).toBeGreaterThan(0)

      await page.goto(`/account/orders/${created.id}`)
      await expect(page.getByRole('heading', { name: `Order ${created.order_number}` })).toBeVisible()
      await expect(page.getByText('Pending', { exact: true }).first()).toBeVisible()
      await expect(page.getByText('Complete your payment to confirm your order.')).toBeVisible()

      const payu = page.getByRole('button', { name: 'Pay with BLIK, Przelewy24 or card', exact: true })
      const stripe = page.getByRole('button', { name: 'Pay with card', exact: true })
      await expect(payu).toBeEnabled()
      await expect(stripe).toBeEnabled()

      await payu.click()
      await expect(page.getByRole('alert').getByText(PROVIDER_ERROR)).toBeVisible({ timeout: 15_000 })
      expect(payuAttempts).toBe(1)
      await expect(page).toHaveURL(new RegExp(`/account/orders/${created.id}$`))
      await expect(payu).toBeEnabled()

      await stripe.click()
      await expect(page.getByRole('alert').getByText(PROVIDER_ERROR)).toBeVisible({ timeout: 15_000 })
      expect(stripeAttempts).toBe(1)
      await expect(page).toHaveURL(new RegExp(`/account/orders/${created.id}$`))
      await expect(stripe).toBeEnabled()

      // Still unpaid: pending, no method recorded, nothing collected, and the
      // status the shopper can see is still Pending rather than Paid.
      const after = await api.getOrder(accessToken, created.id)
      expect(after.status).toBe('pending')
      expect(after.payment_method ?? null).toBeNull()
      expect(after.amount_due).toBe(created.amount_due)
      await expect(page.getByText('Pending', { exact: true }).first()).toBeVisible()
      await expect(page.getByText('Paid', { exact: true })).toHaveCount(0)
      expect(hostedCheckoutAttempts).toBe(0)
    }
    finally {
      if (productId) await api.deleteProduct(adminToken, productId).catch(() => {})
      await api.dispose()
    }
  })
})
