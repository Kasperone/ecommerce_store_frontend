// WCAG 2.4.3 Focus Order — the add-address dialog. Checkout is covered by
// checkout-focus-order.spec.ts; login, password recovery, personal sign-up,
// account profile, and account security by auth-focus-order.spec.ts. Axe
// cannot verify tab order; this spec is the guardrail (see e2e/a11y/sweep.ts).
import { expect, test, type Page } from '@playwright/test'
import { ApiClient } from '../fixtures/apiClient'
import { randomEphemeralUser, type TestUser } from '../fixtures/testUser'
import { collectFocusTrail, indexOfFocusStop, type FocusStop } from '../helpers/focusTrail'

test.use({ storageState: { cookies: [], origins: [] } })
test.setTimeout(120_000)

const ADD_DIALOG_TITLE = 'Add an address'

// Twelve form stops from Label through Save address. The dialog also has a
// Close control, so a forward walk from Label wraps a little past Save.
// collectFocusTrail reports a repeated stop as a trap (in nuxt dev a longer
// walk can also enter the devtools frame). Twenty steps still includes Save
// address without repeating a stop often enough to trip that check.
const FORM_TAB_STEPS = 20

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

function cycleFromLabel(trail: FocusStop[]): FocusStop[] {
  const wrapped = trail.findIndex((stop, index) => index > 0 && stop.role === 'textbox' && stop.name === 'Label')
  return wrapped === -1 ? trail : trail.slice(0, wrapped)
}

async function trailFrom(
  page: Page,
  focus: () => Promise<void>,
  validate: (trail: FocusStop[]) => void,
) {
  await expect(async () => {
    await focus()
    validate(await collectFocusTrail(page, { maxSteps: FORM_TAB_STEPS }))
  }).toPass({ timeout: 15_000 })
}

async function focusInsideAddDialog(page: Page): Promise<boolean> {
  return page.evaluate((title) => {
    const dialog = [...document.querySelectorAll<HTMLElement>('[role="dialog"]')]
      .find(el => (el.textContent ?? '').includes(title))
    const active = document.activeElement
    return !!dialog && !!active && dialog.contains(active)
  }, ADD_DIALOG_TITLE)
}

async function describeFocus(page: Page): Promise<string> {
  return page.evaluate(() => {
    const el = document.activeElement
    if (!el || el === document.body) return 'body'
    const html = el as HTMLElement
    const name = html.getAttribute('aria-label')
      ?? (html.textContent ?? '').replace(/\s+/g, ' ').trim().slice(0, 80)
    return `${html.tagName.toLowerCase()}[${html.getAttribute('role') ?? ''}] ${name}`
  })
}

test.describe('Add-address dialog focus order', () => {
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
      // Tokens rotate, so each context gets its own login.
      const { refreshCookie } = await api.loginViaApi(customer.email, customer.password)
      await page.context().addCookies([refreshCookie])
    }
    finally {
      await api.dispose()
    }
  }

  test('opening the dialog moves focus inside, tabs the form in order, and Cancel restores Add address @smoke', async ({ page }) => {
    await asCustomer(page)
    await page.goto('/account/addresses')
    // The heading is in the SSR shell. The empty state is client-gated on the
    // address query, and the dialog itself resolves after hydration.
    await expect(page.getByText('You have no saved addresses yet.')).toBeVisible({ timeout: 60_000 })

    const addButton = page.getByRole('button', { name: 'Add address', exact: true })
    const dialog = page.getByRole('dialog', { name: ADD_DIALOG_TITLE })
    await expect(async () => {
      await addButton.click()
      await expect(dialog).toBeVisible({ timeout: 2_000 })
    }).toPass({ timeout: 20_000 })

    await expect.poll(() => focusInsideAddDialog(page), {
      timeout: 15_000,
      message: 'opening Add address should move focus into the dialog',
    }).toBe(true)

    await page.keyboard.press('Shift+Tab')
    expect(
      await focusInsideAddDialog(page),
      `Shift+Tab left the dialog (${await describeFocus(page)})`,
    ).toBe(true)
    for (let step = 0; step < FORM_TAB_STEPS; step++) {
      await page.keyboard.press('Tab')
      expect(
        await focusInsideAddDialog(page),
        `Tab ${step + 1} left the dialog (${await describeFocus(page)})`,
      ).toBe(true)
    }

    const text = (name: string) => (stop: FocusStop) => stop.role === 'textbox' && stop.name === name
    // USelect's trigger is a combobox button. focusTrail reports a <button> as
    // role "button" even when the attribute is combobox.
    const country = (stop: FocusStop) =>
      (stop.role === 'combobox' || stop.role === 'button') && stop.name === 'Country'
    // UCheckbox is a <button role="checkbox">, which focusTrail reports as
    // "button". A native checkbox would be "checkbox". The name is the label,
    // and each flag has to appear once in the cycle.
    const flag = (name: string) => (stop: FocusStop) =>
      (stop.role === 'checkbox' || stop.role === 'button') && stop.name === name

    await trailFrom(page, () => dialog.getByLabel('Label', { exact: true }).focus(), (trail) => {
      const cycle = cycleFromLabel(trail)
      const once = (pred: (stop: FocusStop) => boolean, label: string) => {
        expect(cycle.filter(pred), `${label} should appear once per cycle: ${JSON.stringify(cycle)}`)
          .toHaveLength(1)
      }

      assertBefore(trail, text('Label'), text('Recipient name'), 'label before recipient')
      assertBefore(trail, text('Recipient name'), text('Street address'), 'recipient before street')
      assertBefore(trail, text('Street address'), text('City'), 'street before city')
      assertBefore(trail, text('City'), text('Postal code'), 'city before postal code')
      assertBefore(trail, text('Postal code'), country, 'postal code before country')
      assertBefore(trail, country, text('State / province'), 'country before state')
      assertBefore(trail, text('State / province'), text('Phone'), 'state before phone')
      assertBefore(trail, text('Phone'), flag('Use as my default shipping address'), 'phone before default shipping')
      assertBefore(
        trail,
        flag('Use as my default shipping address'),
        flag('Use as my default billing address'),
        'default shipping before default billing',
      )
      assertBefore(
        trail,
        flag('Use as my default billing address'),
        stop => stop.role === 'button' && stop.name === 'Cancel',
        'default billing before Cancel',
      )
      assertBefore(
        trail,
        stop => stop.role === 'button' && stop.name === 'Cancel',
        stop => stop.role === 'button' && stop.name === 'Save address',
        'Cancel before Save address',
      )

      once(text('Label'), 'Label')
      once(text('Recipient name'), 'Recipient name')
      once(text('Street address'), 'Street address')
      once(text('City'), 'City')
      once(text('Postal code'), 'Postal code')
      once(country, 'Country')
      once(text('State / province'), 'State / province')
      once(text('Phone'), 'Phone')
      once(flag('Use as my default shipping address'), 'default shipping')
      once(flag('Use as my default billing address'), 'default billing')
      once(stop => stop.role === 'button' && stop.name === 'Cancel', 'Cancel')
      once(stop => stop.role === 'button' && stop.name === 'Save address', 'Save address')

      expect(
        trail.filter(stop => stop.role === 'link' || stop.role === 'body' || stop.name === 'Add address'),
        `focus left the dialog: ${JSON.stringify(trail)}`,
      ).toEqual([])
    })

    await expect.poll(() => focusInsideAddDialog(page), {
      timeout: 5_000,
      message: 'focus should still be inside the dialog after tabbing the form',
    }).toBe(true)

    await dialog.getByRole('button', { name: 'Cancel', exact: true }).click()
    await expect(dialog).toBeHidden({ timeout: 5_000 })
    await expect(addButton).toBeFocused({ timeout: 5_000 })
  })
})
