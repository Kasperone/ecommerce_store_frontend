// WCAG 2.4.3 Focus Order — the new-shipping-zone dialog opened from
// /admin/shipping?tab=zones. This is the create dialog (openCreateZone sets
// the edited zone to null). Checkout, login, password recovery, personal
// sign-up, account profile, account security, the add-address dialog, the
// new-category dialog, the new-collection dialog, the new-product page, the
// product edit page, the variants section, the new-warehouse dialog, the
// new-tax-category dialog, the new-price-list dialog, the new-payment-term
// dialog, the new-coupon dialog, the new-banner dialog, and the new-campaign
// dialog already have their own specs. Axe cannot verify tab order; this
// spec is the guardrail (see e2e/a11y/sweep.ts). The edit dialog, the list
// table, Edit, Delete, the Zones/Methods/Rates tabs, and pagination stay
// out of this cycle. The other admin routes stay uncovered.
import { expect, test, type Page } from '@playwright/test'
import { ApiClient } from '../fixtures/apiClient'
import { KNOWN_ADMIN } from '../fixtures/testUser'
import { collectFocusTrail, indexOfFocusStop, type FocusStop } from '../helpers/focusTrail'

test.use({ storageState: { cookies: [], origins: [] } })
test.setTimeout(120_000)

const DIALOG_TITLE = 'New shipping zone'

// Close, Name, Description, Sort order, Increment, Decrement, Active,
// Countries, Volumetric weight divisor, Increment, Decrement, Cancel, Save.
// That is 13 controls. Tab wraps on this trap, and one more step lands on
// Close again (14). Sort order creates at 0, so Decrement is kept at the
// floor. The volumetric divisor creates empty.
const FORM_TAB_STEPS = 14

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

// Collapse only consecutive identical stops. This dialog has none; the
// helper stays local so a later duplicate cannot hide inside the order check.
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
    validate(await collectFocusTrail(page, { maxSteps: FORM_TAB_STEPS }))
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

test.describe('New-shipping-zone dialog focus order', () => {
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

  test('opening the dialog moves focus inside, tabs the form in order, and Cancel restores New zone @smoke', async ({ page }) => {
    await asAdmin(page)
    await page.goto('/admin/shipping?tab=zones')
    // 60s: the first hit on this admin route pays the Vite compile. The
    // list query and the dialog are client-gated, so a heading of
    // "Shipping" is not ready.
    const opener = page.getByRole('button', { name: 'New zone', exact: true })
    await expect(opener).toBeVisible({ timeout: 60_000 })
    await page.waitForLoadState('networkidle', { timeout: 15_000 }).catch(() => {})

    // The opener is "New zone". The dialog's accessible name is "New shipping zone".
    const dialog = page.getByRole('dialog', { name: DIALOG_TITLE })
    await expect(async () => {
      await opener.click({ timeout: 5_000 })
      await expect(dialog).toBeVisible({ timeout: 2_000 })
    }).toPass({ timeout: 30_000 })

    // Playwright's accessible name includes the required asterisk. The field
    // is the ready signal before the trail. Create defaults: sort order 0,
    // active on, no countries, volumetric divisor empty.
    const nameField = dialog.getByRole('textbox', { name: 'Name*', exact: true })
    const descriptionField = dialog.getByRole('textbox', { name: 'Description', exact: true })
    const sortOrder = dialog.getByRole('spinbutton', { name: 'Sort order', exact: true })
    const divisor = dialog.getByRole('spinbutton', { name: 'Volumetric weight divisor (cm³/kg)', exact: true })
    const countries = dialog.getByRole('button', { name: 'Pick countries…', exact: true })
    const active = dialog.getByRole('checkbox', { name: 'Active', exact: true })
    await expect(nameField).toBeVisible({ timeout: 15_000 })
    await expect(nameField).toBeEnabled({ timeout: 5_000 })
    await expect(nameField).toHaveValue('', { timeout: 5_000 })
    await expect(descriptionField).toHaveValue('', { timeout: 5_000 })
    await expect(sortOrder).toBeVisible({ timeout: 5_000 })
    await expect(sortOrder).toHaveValue('0', { timeout: 5_000 })
    await expect(divisor).toBeVisible({ timeout: 5_000 })
    await expect(divisor).toHaveValue('', { timeout: 5_000 })
    await expect(countries).toBeVisible({ timeout: 5_000 })
    await expect(dialog.getByRole('combobox')).toHaveCount(0, { timeout: 5_000 })
    await expect(active).toBeEnabled({ timeout: 5_000 })
    await expect(active).toBeChecked({ timeout: 5_000 })

    await expect.poll(() => focusInsideDialog(page), {
      timeout: 15_000,
      message: 'opening New shipping zone should move focus into the dialog',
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
    // Name-only matches Increment and Decrement twice each. Pin the index.
    const stepper = (name: string, at: number) => (stop: FocusStop, index: number) =>
      index === at && stop.role === 'button' && stop.name === name
    // focusTrail reads the <label> text. The required asterisk is CSS
    // generated content, so the trail's name is "Name".
    // Description is a UTextarea. focusTrail does not read a placeholder off
    // a textarea, so the stop name is empty.
    const description = (stop: FocusStop, index: number) =>
      index === 2 && stop.role === 'textarea' && stop.name === ''
    // UCheckbox is a <button role="checkbox">. focusTrail reports a <button>
    // as "button" and reads the checkbox label. Active is checked on create.
    const activeStop = (stop: FocusStop) => stop.role === 'button' && stop.name === 'Active'
    // USelectMenu's closed trigger is named with its placeholder.
    const countriesStop = (stop: FocusStop) => stop.role === 'button' && stop.name === 'Pick countries…'

    const expected: ExpectedStop[] = [
      { label: 'Close', ok: button('Close') },
      { label: 'Name', ok: text('Name') },
      { label: 'Description', ok: description },
      { label: 'Sort order', ok: text('Sort order') },
      { label: 'Sort order increment', ok: stepper('Increment', 4) },
      { label: 'Sort order decrement', ok: stepper('Decrement', 5) },
      { label: 'Active', ok: activeStop },
      { label: 'Countries', ok: countriesStop },
      { label: 'Volumetric weight divisor (cm³/kg)', ok: text('Volumetric weight divisor (cm³/kg)') },
      { label: 'Divisor increment', ok: stepper('Increment', 9) },
      { label: 'Divisor decrement', ok: stepper('Decrement', 10) },
      { label: 'Cancel', ok: button('Cancel') },
      { label: 'Save', ok: button('Save') },
    ]

    await trailFrom(page, () => dialog.getByRole('button', { name: 'Close', exact: true }).focus(), (trail) => {
      const cycle = cycleFrom(collapseConsecutive(trail), button('Close'))
      expectCycle(cycle, expected)

      for (const hidden of [
        'Internal note — not shown to customers.',
        'A country can belong to only one zone.',
        'Carrier standard: 5000 for PL/EU ground, 6000 international air, 4000 some express. Leave empty to bill by actual weight only.',
        '5000',
        'Countries',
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
