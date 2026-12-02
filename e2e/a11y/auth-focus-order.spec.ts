// WCAG 2.4.3 Focus Order — auth and account forms. Checkout is covered by
// checkout-focus-order.spec.ts. Axe cannot verify tab order; this spec is the
// guardrail (see e2e/a11y/sweep.ts header).
import { expect, test, type Page } from '@playwright/test'
import { ApiClient } from '../fixtures/apiClient'
import { randomEphemeralUser, type TestUser } from '../fixtures/testUser'
import { collectFocusTrail, indexOfFocusStop, type FocusStop } from '../helpers/focusTrail'

test.use({ storageState: { cookies: [], origins: [] } })
test.setTimeout(120_000)

function assertBefore(
  trail: FocusStop[],
  earlier: (stop: FocusStop) => boolean,
  later: (stop: FocusStop) => boolean,
  label: string,
) {
  const earlierIdx = indexOfFocusStop(trail, earlier)
  const laterIdx = indexOfFocusStop(trail, later)
  expect(earlierIdx, `${label}: earlier stop missing from ${JSON.stringify(trail)}`)
    .toBeGreaterThanOrEqual(0)
  expect(laterIdx, `${label}: later stop missing from ${JSON.stringify(trail)}`)
    .toBeGreaterThan(earlierIdx)
}

async function trailFrom(
  page: Page,
  focus: () => Promise<void>,
  validate: (trail: FocusStop[]) => void,
  maxSteps = 40,
) {
  await expect(async () => {
    await focus()
    validate(await collectFocusTrail(page, { maxSteps }))
  }).toPass({ timeout: 15_000 })
}

test.describe('Auth and account focus order', () => {
  test('login: email, password, remember me, then Login; recovery link stays in the form @smoke', async ({ page }) => {
    await page.goto('/login')
    const email = page.getByLabel('Email').first()
    await expect(email).toBeVisible({ timeout: 60_000 })

    await trailFrom(page, () => email.focus(), (trail) => {
      assertBefore(trail, s => s.role === 'textbox' && s.name === 'Email', s => s.role === 'link' && s.name === 'Forgot password?', 'email before forgot password')
      // The hint sits on the password label row, so it is reached before the
      // password field and still before Login. tabindex=-1 used to skip it.
      assertBefore(trail, s => s.role === 'link' && s.name === 'Forgot password?', s => s.role === 'textbox' && s.name === 'Password', 'forgot password before password')
      assertBefore(trail, s => s.role === 'textbox' && s.name === 'Password', s => s.role === 'checkbox' && s.name === 'Remember me', 'password before remember me')
      assertBefore(trail, s => s.role === 'checkbox' && s.name === 'Remember me', s => s.role === 'button' && s.name === 'Login', 'remember me before Login')
    })
  })

  test('password recovery: email, then send, then back to login @smoke', async ({ page }) => {
    await page.goto('/password-recovery')
    const email = page.getByLabel('Email')
    await expect(email).toBeVisible({ timeout: 60_000 })

    // Three stops, then focus wraps. A longer walk repeats the email field and
    // collectFocusTrail reports that as a trap (in nuxt dev it also enters the
    // devtools frame). Eight steps still covers email → send → back to login.
    await trailFrom(page, () => email.focus(), (trail) => {
      assertBefore(trail, s => s.role === 'textbox' && s.name === 'Email', s => s.role === 'button' && s.name === 'Send reset link', 'email before send')
      assertBefore(trail, s => s.role === 'button' && s.name === 'Send reset link', s => s.role === 'link' && s.name === 'Go to login', 'send before back to login')
    }, 8)
  })

  test('personal sign-up follows the field order through Continue @smoke', async ({ page }) => {
    await page.goto('/sign-up')
    const firstName = page.getByLabel('First name').first()
    await expect(firstName).toBeVisible({ timeout: 60_000 })

    const text = (name: string) => (s: FocusStop) => s.role === 'textbox' && s.name === name
    await trailFrom(page, () => firstName.focus(), (trail) => {
      assertBefore(trail, text('First name'), text('Last name'), 'first before last')
      assertBefore(trail, text('Last name'), text('Email'), 'last before email')
      assertBefore(trail, text('Email'), text('Phone'), 'email before phone')
      assertBefore(trail, text('Phone'), text('Password'), 'phone before password')
      assertBefore(trail, text('Password'), text('Confirm password'), 'password before confirm')
      assertBefore(trail, text('Confirm password'), s => s.role === 'button' && s.name === 'Continue', 'confirm before Continue')
    })
  })

  test.describe('signed-in customer', () => {
    let customer: TestUser

    test.beforeAll(async () => {
      const api = await ApiClient.create()
      try {
        customer = randomEphemeralUser()
        await api.register(customer)
        await api.markVerified(customer.email)
      }
      finally {
        await api.dispose()
      }
    })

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

    test('account profile: name, phone, then save @smoke', async ({ page }) => {
      await asCustomer(page)
      await page.goto('/account/profile')
      const firstName = page.getByLabel('First name')
      await expect(firstName).toBeVisible({ timeout: 60_000 })

      const text = (name: string) => (s: FocusStop) => s.role === 'textbox' && s.name === name
      await trailFrom(page, () => firstName.focus(), (trail) => {
        assertBefore(trail, text('First name'), text('Last name'), 'first before last')
        assertBefore(trail, text('Last name'), text('Phone'), 'last before phone')
        assertBefore(trail, text('Phone'), s => s.role === 'button' && s.name === 'Save changes', 'phone before save')
      })
    })

    test('account security: password fields, update, then sign out everywhere @smoke', async ({ page }) => {
      await asCustomer(page)
      await page.goto('/account/security')
      const current = page.getByLabel('Current password')
      await expect(current).toBeVisible({ timeout: 60_000 })

      const text = (name: string) => (s: FocusStop) => s.role === 'textbox' && s.name === name
      await trailFrom(page, () => current.focus(), (trail) => {
        assertBefore(trail, text('Current password'), text('New password'), 'current before new')
        assertBefore(trail, text('New password'), text('Confirm new password'), 'new before confirm')
        assertBefore(
          trail,
          text('Confirm new password'),
          s => s.role === 'button' && s.name === 'Update password',
          'confirm before update',
        )
        assertBefore(
          trail,
          s => s.role === 'button' && s.name === 'Update password',
          s => s.role === 'button' && s.name === 'Sign out everywhere',
          'update before sign out everywhere',
        )
      })
    })
  })
})
