// WCAG 2.4.3 Focus Order — the add-tax-rate dialog opened from /admin/tax
// by "Add rate". This is the create dialog (openCreateRate sets the edited
// rate to null). It is not the new-tax-category dialog on the same page
// (opened by "New category"; see tax-category-focus-order.spec.ts), the
// product-category dialog, or the price-list dialog. Checkout, login,
// password recovery, personal sign-up, account profile, account security,
// the add-address dialog, the new-category dialog, the new-collection
// dialog, the new-product page, the product edit page, the variants
// section, the new-warehouse dialog, the new-tax-category dialog, the
// new-price-list dialog, the new-payment-term dialog, the new-coupon
// dialog, the new-banner dialog, and the new-campaign dialog already have
// their own specs. Axe cannot verify tab order; this spec is the guardrail
// (see e2e/a11y/sweep.ts). The edit dialog, the category list, the rate
// table, Edit, Delete, and "New category" stay out of this cycle. The
// other admin routes stay uncovered.
import { expect, test, type Page } from '@playwright/test'
import { ApiClient } from '../fixtures/apiClient'
import { KNOWN_ADMIN } from '../fixtures/testUser'
import { collectFocusTrail, indexOfFocusStop, type FocusStop } from '../helpers/focusTrail'

test.use({ storageState: { cookies: [], origins: [] } })
test.setTimeout(120_000)

const DIALOG_TITLE = 'Add tax rate'

// Close, Country, Rate (%), Increment, Decrement, Valid from, Valid to,
// Cancel, Save. That is 9 controls. Chromium tabs through each part of a
// type="date" input while focus stays on that input, and focusTrail records
// the input once per part (4). The raw walk is 9 + 3 extra recordings for
// each of the two date fields, and one more step lands on Close again (16).
// repeatLimit sits above those 4 recordings. The order assertion collapses
// consecutive recordings of the same date field back to one stop.
const FORM_TAB_STEPS = 16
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

// Date parts are the same focused input. Collapse only consecutive repeats.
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

test.describe('Add-tax-rate dialog focus order', () => {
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

  test('opening the dialog moves focus inside, tabs the form in order, and Cancel restores Add rate @smoke', async ({ page }) => {
    await asAdmin(page)
    await page.goto('/admin/tax')
    // 60s: the first hit on this admin route pays the Vite compile. The
    // page auto-selects the first category before "Add rate" renders, so a
    // heading of "Tax" is not ready. This spec does not open "New category".
    const opener = page.getByRole('button', { name: 'Add rate', exact: true })
    await expect(opener).toBeVisible({ timeout: 60_000 })
    await page.waitForLoadState('networkidle', { timeout: 15_000 }).catch(() => {})

    // The opener is "Add rate". The dialog's accessible name is "Add tax rate".
    const dialog = page.getByRole('dialog', { name: DIALOG_TITLE })
    await expect(async () => {
      await opener.click({ timeout: 5_000 })
      await expect(dialog).toBeVisible({ timeout: 2_000 })
    }).toPass({ timeout: 30_000 })

    // Playwright's accessible name includes the required asterisk. The field
    // is the ready signal before the trail. Create defaults: country empty,
    // rate 23, both dates empty.
    const countryField = dialog.getByRole('textbox', { name: 'Country*', exact: true })
    const rateField = dialog.getByRole('spinbutton', { name: 'Rate (%)*', exact: true })
    const validFrom = dialog.getByRole('textbox', { name: 'Valid from*', exact: true })
    const validTo = dialog.getByRole('textbox', { name: 'Valid to', exact: true })
    await expect(countryField).toBeVisible({ timeout: 15_000 })
    await expect(countryField).toBeEnabled({ timeout: 5_000 })
    await expect(countryField).toHaveValue('', { timeout: 5_000 })
    await expect(rateField).toBeVisible({ timeout: 5_000 })
    await expect(rateField).toHaveValue('23', { timeout: 5_000 })
    await expect(validFrom).toHaveValue('', { timeout: 5_000 })
    await expect(validTo).toHaveValue('', { timeout: 5_000 })
    await expect(dialog.getByRole('combobox')).toHaveCount(0, { timeout: 5_000 })

    await expect.poll(() => focusInsideDialog(page), {
      timeout: 15_000,
      message: 'opening Add tax rate should move focus into the dialog',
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
    // Increment and Decrement each appear once. Pin the index anyway.
    const stepper = (name: string, at: number) => (stop: FocusStop, index: number) =>
      index === at && stop.role === 'button' && stop.name === name
    // focusTrail reads the <label> text. The required asterisk is CSS
    // generated content, so the trail's name is "Country" and "Rate (%)".
    // The placeholder "PL" is not the stop name. type="date" still reports
    // textbox. Each date collapses to one stop. Rate creates at 23, so both
    // stepper buttons are enabled.

    const expected: ExpectedStop[] = [
      { label: 'Close', ok: button('Close') },
      { label: 'Country', ok: text('Country') },
      { label: 'Rate (%)', ok: text('Rate (%)') },
      { label: 'Rate increment', ok: stepper('Increment', 3) },
      { label: 'Rate decrement', ok: stepper('Decrement', 4) },
      { label: 'Valid from', ok: text('Valid from') },
      { label: 'Valid to', ok: text('Valid to') },
      { label: 'Cancel', ok: button('Cancel') },
      { label: 'Save', ok: button('Save') },
    ]

    await trailFrom(page, () => dialog.getByRole('button', { name: 'Close', exact: true }).focus(), (trail) => {
      const cycle = cycleFrom(collapseConsecutive(trail), button('Close'))
      expectCycle(cycle, expected)

      for (const hidden of [
        'PL',
        'ISO 3166-1 alpha-2 (e.g. PL, DE).',
        'Blank = still in force.',
        'New category',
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
