// WCAG 2.4.3 Focus Order — the new-coupon dialog opened from /admin/coupons.
// This is the create dialog (openCreate sets the edited row to null). It is
// not the payment-term dialog, the price-list dialog, the product page, the
// product-category dialog, or the tax-category dialog. Checkout, login,
// password recovery, personal sign-up, account profile, account security,
// the add-address dialog, the new-category dialog, the new-collection dialog,
// the new-product page, the product edit page, the variants section, the
// new-warehouse dialog, the new-tax-category dialog, the new-price-list
// dialog, and the new-payment-term dialog already have their own specs.
// Axe cannot verify tab order; this spec is the guardrail (see
// e2e/a11y/sweep.ts). The edit dialog (openEdit), the list table, the name
// buttons, Edit, Delete, the filters, pagination, and
// AdminCouponDeleteConfirm stay out of this cycle. The other admin routes
// stay uncovered.
import { expect, test, type Page } from '@playwright/test'
import { ApiClient } from '../fixtures/apiClient'
import { KNOWN_ADMIN } from '../fixtures/testUser'
import { collectFocusTrail, indexOfFocusStop, type FocusStop } from '../helpers/focusTrail'

test.use({ storageState: { cookies: [], origins: [] } })
test.setTimeout(120_000)

const DIALOG_TITLE = 'New coupon'

// Close, Code, Description, Discount type, Value, Increment, Decrement,
// Minimum order amount, Increment, Decrement, Maximum uses, Increment,
// Decrement, Max uses per customer, Increment, Decrement, Starts at,
// Ends at, Automatic discount, Active, Cancel, Save. That is 22 controls.
// Chromium tabs through each part of a datetime-local input while focus
// stays on that input, and focusTrail records the input once per part (7).
// The raw walk is 22 + 6 extra recordings for each of the two datetime
// fields, and one more step lands on Close again (35). repeatLimit sits
// above those 7 recordings. Increment still appears four times in the
// cycle, under that cap. The order assertion collapses consecutive
// recordings of the same datetime field back to one stop.
const FORM_TAB_STEPS = 35
const REPEAT_LIMIT = 8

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

// datetime-local parts are the same focused input. Collapse only consecutive
// repeats so Increment, which recurs later in the cycle, stays a separate stop.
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

test.describe('New-coupon dialog focus order', () => {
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

  test('opening the dialog moves focus inside, tabs the form in order, and Cancel restores New coupon @smoke', async ({ page }) => {
    await asAdmin(page)
    await page.goto('/admin/coupons')
    // 60s: the first hit on this admin route pays the Vite compile. The
    // list query and the dialog are client-gated, so a heading of
    // "Coupons" is not ready.
    const opener = page.getByRole('button', { name: 'New coupon', exact: true })
    await expect(opener).toBeVisible({ timeout: 60_000 })
    await page.waitForLoadState('networkidle', { timeout: 15_000 }).catch(() => {})

    // The opener and the dialog share the accessible name "New coupon".
    // They are still separate locators.
    const dialog = page.getByRole('dialog', { name: DIALOG_TITLE })
    await expect(async () => {
      await opener.click({ timeout: 5_000 })
      await expect(dialog).toBeVisible({ timeout: 2_000 })
    }).toPass({ timeout: 30_000 })

    // Playwright's accessible name includes the required asterisk. The field
    // is the ready signal before the trail. Create defaults: percent, no
    // currency field, empty numbers, automatic off, active on.
    const codeField = dialog.getByRole('textbox', { name: 'Code*', exact: true })
    const descriptionField = dialog.getByRole('textbox', { name: 'Description', exact: true })
    const discountTypeTrigger = dialog.getByRole('combobox')
    const valueField = dialog.getByRole('spinbutton', { name: 'Value*', exact: true })
    const automaticSwitch = dialog.getByRole('switch', { name: 'Automatic discount', exact: true })
    const activeSwitch = dialog.getByRole('switch', { name: 'Active', exact: true })
    await expect(codeField).toBeVisible({ timeout: 15_000 })
    await expect(codeField).toBeEnabled({ timeout: 5_000 })
    await expect(codeField).toHaveValue('', { timeout: 5_000 })
    await expect(descriptionField).toBeVisible({ timeout: 5_000 })
    await expect(descriptionField).toHaveValue('', { timeout: 5_000 })
    await expect(discountTypeTrigger).toBeVisible({ timeout: 5_000 })
    await expect(discountTypeTrigger).toContainText('Percentage', { timeout: 5_000 })
    await expect(dialog.getByRole('combobox')).toHaveCount(1, { timeout: 5_000 })
    await expect(valueField).toBeVisible({ timeout: 5_000 })
    await expect(valueField).toHaveValue('', { timeout: 5_000 })
    await expect(automaticSwitch).toBeEnabled({ timeout: 5_000 })
    await expect(automaticSwitch).not.toBeChecked({ timeout: 5_000 })
    await expect(activeSwitch).toBeEnabled({ timeout: 5_000 })
    await expect(activeSwitch).toBeChecked({ timeout: 5_000 })

    await expect.poll(() => focusInsideDialog(page), {
      timeout: 15_000,
      message: 'opening New coupon should move focus into the dialog',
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
    // focusTrail reads the <label> text. The required asterisk is CSS
    // generated content, so the trail's name is "Code" (Playwright's
    // accessible name includes the asterisk).
    // USelect's trigger is a <button role="combobox"> with no aria-label.
    // focusTrail reports a <button> as "button" and does not read a
    // form-field label off a button, so the stop name is the selected
    // option "Percentage", not "Discount type". The closed options are not
    // stops. Reka's bubble <select> is aria-hidden and tabindex -1.
    const discountType = (stop: FocusStop) => stop.role === 'button' && stop.name === 'Percentage'
    // UInputNumber puts the focused control on an <input>. focusTrail reports
    // that as "textbox" and reads the label. The hint is not the stop name.
    // On create the four values are null; the trail asserts the label only.
    // Description is a UTextarea with no placeholder. focusTrail does not
    // read a label off a <textarea>, so the stop name is empty.
    const description = (stop: FocusStop, index: number) =>
      index === 2 && stop.role === 'textarea' && stop.name === ''
    // USwitch is a <button role="switch">. focusTrail reports a <button> as
    // "button" and reads aria-label. The help text is not the stop name.
    // Both switches are enabled on create, so both are stops.
    const automatic = (stop: FocusStop) => stop.role === 'button' && stop.name === 'Automatic discount'
    const active = (stop: FocusStop) => stop.role === 'button' && stop.name === 'Active'

    // Template order for the create dialog (discount type percent). Currency
    // is v-if and is not in the DOM. Value stays in the DOM. Each
    // UInputNumber is the input, then Increment, then Decrement. The dialog
    // chrome's Close control is first. The hidden submit button
    // (tabindex -1) is not a stop. Footer is Cancel, then Save.
    const expected: ExpectedStop[] = [
      { label: 'Close', ok: button('Close') },
      { label: 'Code', ok: text('Code') },
      { label: 'Description', ok: description },
      { label: 'Discount type', ok: discountType },
      { label: 'Value', ok: text('Value') },
      { label: 'Value increment', ok: stepper('Increment', 5) },
      { label: 'Value decrement', ok: stepper('Decrement', 6) },
      { label: 'Minimum order amount', ok: text('Minimum order amount') },
      { label: 'Minimum order increment', ok: stepper('Increment', 8) },
      { label: 'Minimum order decrement', ok: stepper('Decrement', 9) },
      { label: 'Maximum uses', ok: text('Maximum uses') },
      { label: 'Maximum uses increment', ok: stepper('Increment', 11) },
      { label: 'Maximum uses decrement', ok: stepper('Decrement', 12) },
      { label: 'Max uses per customer', ok: text('Max uses per customer') },
      { label: 'Per customer increment', ok: stepper('Increment', 14) },
      { label: 'Per customer decrement', ok: stepper('Decrement', 15) },
      { label: 'Starts at', ok: text('Starts at') },
      { label: 'Ends at', ok: text('Ends at') },
      { label: 'Automatic discount', ok: automatic },
      { label: 'Active', ok: active },
      { label: 'Cancel', ok: button('Cancel') },
      { label: 'Save', ok: button('Save') },
    ]

    await trailFrom(page, () => dialog.getByRole('button', { name: 'Close', exact: true }).focus(), (trail) => {
      const cycle = cycleFrom(collapseConsecutive(trail), button('Close'))
      expectCycle(cycle, expected)

      for (const hidden of [
        'Stored uppercase, must be unique.',
        'Percentage off, 1–100.',
        'Fixed amount off in the chosen currency.',
        'Leave empty for no minimum.',
        'Leave empty for unlimited redemptions.',
        'Leave empty for no per-customer limit. Independent of the total cap.',
        'Optional. End must be after start.',
        'Applied automatically at checkout — no code entry.',
        'Fixed amount',
        'Free shipping',
        'Currency',
        'Discount type',
        'Edit',
        'Delete',
        'Search',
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
