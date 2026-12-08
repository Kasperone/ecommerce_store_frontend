// WCAG 2.4.3 Focus Order — the new-shipping-rate dialog opened from
// /admin/shipping?tab=rates. This is the create dialog (openCreateRate sets
// the edited rate to null). Checkout, login, password recovery, personal
// sign-up, account profile, account security, the add-address dialog, the
// new-category dialog, the new-collection dialog, the new-product page, the
// product edit page, the variants section, the new-warehouse dialog, the
// new-tax-category dialog, the new-price-list dialog, the new-payment-term
// dialog, the new-coupon dialog, the new-banner dialog, and the new-campaign
// dialog already have their own specs. Axe cannot verify tab order; this
// spec is the guardrail (see e2e/a11y/sweep.ts). The edit dialog, the list
// table, Edit, Delete, the filters, the Zones/Methods/Rates tabs, and the
// tier editors inside the closed details stay out of this cycle. The other
// admin routes stay uncovered.
import { expect, test, type Page } from '@playwright/test'
import { ApiClient } from '../fixtures/apiClient'
import { KNOWN_ADMIN } from '../fixtures/testUser'
import { collectFocusTrail, indexOfFocusStop, type FocusStop } from '../helpers/focusTrail'

test.use({ storageState: { cookies: [], origins: [] } })
test.setTimeout(120_000)

const DIALOG_TITLE = 'New shipping rate'

// Close, Zone, Method, Currency, Amount, Increment, Decrement, Free above
// subtotal, Increment, Decrement, Configure subtotal tiers (0), Configure
// weight tiers (0), Subtotal, Increment, Decrement, Weight, Increment,
// Decrement, Cancel, Save. That is 20 controls. Tab wraps on this trap,
// and one more step lands on Close again (21). Increment appears four
// times in the cycle. repeatLimit sits above that. The closed <details>
// hide Add tier, Add weight tier, and the tier inputs.
const FORM_TAB_STEPS = 21
const REPEAT_LIMIT = 5

type ExpectedStop = {
  label: string
  ok: (stop: FocusStop, index: number) => boolean
}

function cycleFrom(
  trail: FocusStop[],
  start: (stop: FocusStop) => boolean,
): FocusStop[] {
  const first = trail.findIndex(start)
  if (first === -1) return trail
  const wrapped = trail.findIndex((stop, index) => index > first && start(stop))
  return wrapped === -1 ? trail.slice(first) : trail.slice(first, wrapped)
}

// Collapse only consecutive identical stops. Increment recurs later in the
// cycle and must stay a separate stop.
function collapseConsecutive(trail: FocusStop[]): FocusStop[] {
  const collapsed: FocusStop[] = []
  for (const stop of trail) {
    const prev = collapsed[collapsed.length - 1]
    if (
      prev
      && prev.role === stop.role
      && prev.name === stop.name
      && prev.testId === stop.testId
    ) continue
    collapsed.push(stop)
  }
  return collapsed
}

function expectCycle(cycle: FocusStop[], expected: ExpectedStop[]) {
  const rendered = JSON.stringify(cycle)
  expect(cycle, `cycle length (${rendered})`).toHaveLength(expected.length)
  for (let index = 0; index < expected.length; index++) {
    const item = expected[index]!
    const at = indexOfFocusStop(cycle, item.ok)
    expect(at, `${item.label} missing from ${rendered}`).toBe(index)
    expect(
      cycle.filter(item.ok),
      `${item.label} should appear once per cycle: ${rendered}`,
    ).toHaveLength(1)
  }
}

async function trailFrom(
  page: Page,
  focus: () => Promise<void>,
  validate: (trail: FocusStop[]) => void,
) {
  await expect(async () => {
    await focus()
    validate(await collectFocusTrail(page, { maxSteps: FORM_TAB_STEPS, repeatLimit: REPEAT_LIMIT }))
  }).toPass({ timeout: 15_000 })
}

async function focusInsideDialog(page: Page): Promise<boolean> {
  return page.evaluate((title) => {
    const dialog = [...document.querySelectorAll<HTMLElement>('[role="dialog"]')]
      .find(el => (el.textContent ?? '').includes(title))
    const active = document.activeElement
    return !!dialog && !!active && dialog.contains(active)
  }, DIALOG_TITLE)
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

test.describe('New-shipping-rate dialog focus order', () => {
  async function asAdmin(page: Page) {
    const api = await ApiClient.create()
    try {
      // Tokens rotate, so each context gets its own login.
      const { refreshCookie } = await api.loginViaApi(KNOWN_ADMIN.email, KNOWN_ADMIN.password)
      await page.context().addCookies([{
        name: refreshCookie.name,
        value: refreshCookie.value,
        domain: refreshCookie.domain,
        path: refreshCookie.path,
        httpOnly: refreshCookie.httpOnly,
        secure: refreshCookie.secure,
        sameSite: refreshCookie.sameSite,
      }])
    }
    finally {
      await api.dispose()
    }
  }

  test('opening the dialog moves focus inside, tabs the form in order, and Cancel restores New rate @smoke', async ({ page }) => {
    await asAdmin(page)
    await page.goto('/admin/shipping?tab=rates')
    // 60s: the first hit on this admin route pays the Vite compile. The
    // opener stays disabled until both a zone and a method exist. The demo
    // seed has both. A heading of "Shipping" is not ready.
    const opener = page.getByRole('button', { name: 'New rate', exact: true })
    await expect(opener).toBeVisible({ timeout: 60_000 })
    await expect(opener).toBeEnabled({ timeout: 60_000 })
    await page.waitForLoadState('networkidle', { timeout: 15_000 }).catch(() => {})

    // The opener is "New rate". The dialog's accessible name is "New shipping rate".
    const dialog = page.getByRole('dialog', { name: DIALOG_TITLE })
    await expect(async () => {
      await opener.click({ timeout: 5_000 })
      await expect(dialog).toBeVisible({ timeout: 2_000 })
    }).toPass({ timeout: 30_000 })

    // Playwright's accessible name includes the required asterisk. Amount is
    // the first text field and the ready signal before the trail. Create
    // defaults: no zone, no method, currency USD, amount 0, free-above empty,
    // both tier lists closed, preview subtotal 0, preview weight 0.
    const zone = dialog.getByRole('button', { name: 'Pick a zone…', exact: true })
    const method = dialog.getByRole('button', { name: 'Pick a method…', exact: true })
    const currency = dialog.getByRole('combobox').filter({ hasText: 'USD' })
    const amount = dialog.getByRole('spinbutton', { name: 'Amount*', exact: true })
    const freeAbove = dialog.getByRole('spinbutton', { name: 'Free above subtotal', exact: true })
    const subtotalTiers = dialog.getByText('Configure subtotal tiers', { exact: false })
    const weightTiers = dialog.getByText('Configure weight tiers', { exact: false })
    const subtotal = dialog.getByRole('spinbutton', { name: 'Subtotal', exact: true })
    const weight = dialog.getByRole('spinbutton', { name: 'Weight', exact: true })
    await expect(amount).toBeVisible({ timeout: 15_000 })
    await expect(amount).toBeEnabled({ timeout: 5_000 })
    await expect(amount).toHaveValue('0', { timeout: 5_000 })
    await expect(zone).toBeVisible({ timeout: 5_000 })
    await expect(method).toBeVisible({ timeout: 5_000 })
    await expect(currency).toBeVisible({ timeout: 5_000 })
    await expect(dialog.getByRole('combobox')).toHaveCount(1, { timeout: 5_000 })
    await expect(freeAbove).toBeVisible({ timeout: 5_000 })
    await expect(freeAbove).toHaveValue('', { timeout: 5_000 })
    await expect(subtotalTiers).toBeVisible({ timeout: 5_000 })
    await expect(weightTiers).toBeVisible({ timeout: 5_000 })
    await expect(subtotal).toHaveValue('0', { timeout: 5_000 })
    await expect(weight).toHaveValue('0', { timeout: 5_000 })
    await expect(dialog.getByRole('button', { name: 'Add tier', exact: true })).toHaveCount(0, { timeout: 5_000 })

    await expect.poll(() => focusInsideDialog(page), {
      timeout: 15_000,
      message: 'opening New shipping rate should move focus into the dialog',
    }).toBe(true)

    await page.keyboard.press('Shift+Tab')
    expect(
      await focusInsideDialog(page),
      `Shift+Tab left the dialog (${await describeFocus(page)})`,
    ).toBe(true)
    for (let step = 0; step < FORM_TAB_STEPS; step++) {
      await page.keyboard.press('Tab')
      expect(
        await focusInsideDialog(page),
        `Tab ${step + 1} left the dialog (${await describeFocus(page)})`,
      ).toBe(true)
    }

    const button = (name: string) => (stop: FocusStop) => stop.role === 'button' && stop.name === name
    const text = (name: string) => (stop: FocusStop) => stop.role === 'textbox' && stop.name === name
    // Name-only matches Increment and Decrement four times each. Pin the index.
    const stepper = (name: string, at: number) => (stop: FocusStop, index: number) =>
      index === at && stop.role === 'button' && stop.name === name
    // USelectMenu's closed trigger is named with its placeholder.
    const zoneStop = (stop: FocusStop) => stop.role === 'button' && stop.name === 'Pick a zone…'
    const methodStop = (stop: FocusStop) => stop.role === 'button' && stop.name === 'Pick a method…'
    // USelect's trigger is a <button role="combobox"> with no aria-label.
    // focusTrail reports "button" and the selected option "USD", not "Currency".
    const currencyStop = (stop: FocusStop) => stop.role === 'button' && stop.name === 'USD'
    // focusTrail reads the <label> text. The required asterisk is CSS
    // generated content, so the trail's name is "Amount". Free above has no
    // value on create; the trail asserts the label. <summary> keeps its tag
    // role. The count is part of the name. Preview inputs are named by their
    // own labels, outside the details.
    const subtotalTiersStop = (stop: FocusStop) =>
      stop.role === 'summary' && stop.name === 'Configure subtotal tiers (0)'
    const weightTiersStop = (stop: FocusStop) =>
      stop.role === 'summary' && stop.name === 'Configure weight tiers (0)'

    const expected: ExpectedStop[] = [
      { label: 'Close', ok: button('Close') },
      { label: 'Zone', ok: zoneStop },
      { label: 'Method', ok: methodStop },
      { label: 'Currency', ok: currencyStop },
      { label: 'Amount', ok: text('Amount') },
      { label: 'Amount increment', ok: stepper('Increment', 5) },
      { label: 'Amount decrement', ok: stepper('Decrement', 6) },
      { label: 'Free above subtotal', ok: text('Free above subtotal') },
      { label: 'Free above increment', ok: stepper('Increment', 8) },
      { label: 'Free above decrement', ok: stepper('Decrement', 9) },
      { label: 'Configure subtotal tiers (0)', ok: subtotalTiersStop },
      { label: 'Configure weight tiers (0)', ok: weightTiersStop },
      { label: 'Subtotal', ok: text('Subtotal') },
      { label: 'Subtotal increment', ok: stepper('Increment', 13) },
      { label: 'Subtotal decrement', ok: stepper('Decrement', 14) },
      { label: 'Weight', ok: text('Weight') },
      { label: 'Weight increment', ok: stepper('Increment', 16) },
      { label: 'Weight decrement', ok: stepper('Decrement', 17) },
      { label: 'Cancel', ok: button('Cancel') },
      { label: 'Save', ok: button('Save') },
    ]

    await trailFrom(page, () => dialog.getByRole('button', { name: 'Close', exact: true }).focus(), (trail) => {
      const cycle = cycleFrom(collapseConsecutive(trail), button('Close'))
      expectCycle(cycle, expected)

      for (const hidden of [
        'PLN',
        'EUR',
        'Currency',
        'Base / fallback shipping price in the chosen currency.',
        'Optional. When the cart subtotal reaches this, shipping is zero.',
        'Add tier',
        'Add weight tier',
        'Remove tier',
        'Remove weight tier',
        'Each band overrides the base amount when the cart subtotal reaches its threshold. Bands are evaluated after the free-above check.',
        'Each band charges its amount when the cart\'s total weight is at or below its max. Weight tiers are evaluated before subtotal tiers, so weight wins when both are set.',
        'kg',
        'Preview',
        'Show popup',
        'Edit',
        'Delete',
      ]) {
        expect(
          cycle.filter(stop => stop.name === hidden),
          `${hidden} is not part of the visible tab order: ${JSON.stringify(cycle)}`,
        ).toEqual([])
      }
      expect(
        cycle.filter(stop => stop.name.includes('$') || stop.name.includes('zł') || stop.name.includes('€')),
        `formatted money preview must stay out of the trail: ${JSON.stringify(cycle)}`,
      ).toEqual([])
      expect(
        cycle.filter(stop => stop.role === 'button' && stop.name === ''),
        `hidden submit must stay out of the trail: ${JSON.stringify(cycle)}`,
      ).toEqual([])
      expect(
        cycle.filter(stop => stop.role === 'combobox'),
        `bubble select must stay out of the trail: ${JSON.stringify(cycle)}`,
      ).toEqual([])
    })

    await expect.poll(() => focusInsideDialog(page), {
      timeout: 5_000,
      message: 'focus should still be inside the dialog after tabbing the form',
    }).toBe(true)

    await dialog.getByRole('button', { name: 'Cancel', exact: true }).click()
    await expect(dialog).toBeHidden({ timeout: 5_000 })
    await expect(opener).toBeFocused({ timeout: 5_000 })
  })
})
