// WCAG 2.4.3 Focus Order — the new-payment-term dialog opened from
// /admin/payment-terms. This is not the price-list dialog (that one lives
// on /admin/price-lists and is covered by price-list-focus-order.spec.ts),
// not the product-category dialog (category-focus-order.spec.ts on
// /admin/categories), and not the tax-category dialog
// (tax-category-focus-order.spec.ts on /admin/tax). Checkout is covered by
// checkout-focus-order.spec.ts; login, password recovery, personal sign-up,
// account profile, and account security by auth-focus-order.spec.ts; the
// add-address dialog by address-focus-order.spec.ts; the new-collection
// dialog by collection-focus-order.spec.ts; the new-product page by
// product-focus-order.spec.ts; the product edit page by
// product-edit-focus-order.spec.ts; the variant matrix on that page by
// product-variants-focus-order.spec.ts; the new-warehouse dialog by
// warehouse-focus-order.spec.ts. Axe cannot verify tab order; this spec is
// the guardrail (see e2e/a11y/sweep.ts). The edit dialog (openEdit from the
// name cell and the Edit button), the list table, the name buttons, Edit,
// Delete, pagination, and the window.confirm delete stay out of this cycle.
// openCreate sets the edited term to null, so the dialog opens on the
// create defaults even when terms are already listed. The other admin
// routes stay uncovered.
import { expect, test, type Page } from '@playwright/test'
import { ApiClient } from '../fixtures/apiClient'
import { KNOWN_ADMIN } from '../fixtures/testUser'
import { collectFocusTrail, indexOfFocusStop, type FocusStop } from '../helpers/focusTrail'

test.use({ storageState: { cookies: [], origins: [] } })
test.setTimeout(120_000)

const DIALOG_TITLE = 'New payment term'

// Close, Name, Term type, Days until due, Active, Notes, Cancel, Save.
// Tab wraps on this short trap, and collectFocusTrail throws when one stop
// repeats 6 times (in nuxt dev a longer walk can also enter the devtools
// frame). This dialog has 8 stops, so nine steps is one cycle from Close
// through Save and the repeated Close.
const FORM_TAB_STEPS = 9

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

test.describe('New-payment-term dialog focus order', () => {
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

  test('opening the dialog moves focus inside, tabs the form in order, and Cancel restores New term @smoke', async ({ page }) => {
    await asAdmin(page)
    await page.goto('/admin/payment-terms')
    // 60s: the first hit on this admin route pays the Vite compile. The
    // list query and the dialog are client-gated, so a heading of
    // "Payment terms" is not ready.
    const newTerm = page.getByRole('button', { name: 'New term', exact: true })
    await expect(newTerm).toBeVisible({ timeout: 60_000 })
    await page.waitForLoadState('networkidle', { timeout: 15_000 }).catch(() => {})

    // The opener is "New term". The dialog's accessible name is
    // "New payment term". They do not match.
    const dialog = page.getByRole('dialog', { name: DIALOG_TITLE })
    await expect(async () => {
      await newTerm.click({ timeout: 5_000 })
      await expect(dialog).toBeVisible({ timeout: 2_000 })
    }).toPass({ timeout: 30_000 })
    // Playwright's accessible name includes the required asterisk. The field
    // is the ready signal before the trail; the create dialog opens on the
    // create defaults even when payment terms are already on the page.
    const nameField = dialog.getByRole('textbox', { name: 'Name*', exact: true })
    const termTypeTrigger = dialog.getByRole('combobox')
    const daysField = dialog.getByRole('spinbutton', { name: 'Days until due', exact: true })
    const activeSwitch = dialog.getByRole('switch', { name: 'Active', exact: true })
    await expect(nameField).toBeVisible({ timeout: 15_000 })
    await expect(nameField).toBeEnabled({ timeout: 5_000 })
    await expect(nameField).toHaveValue('', { timeout: 5_000 })
    await expect(termTypeTrigger).toBeVisible({ timeout: 5_000 })
    await expect(termTypeTrigger).toContainText('Net days', { timeout: 5_000 })
    await expect(daysField).toBeVisible({ timeout: 5_000 })
    await expect(daysField).toHaveValue('30', { timeout: 5_000 })
    await expect(activeSwitch).toBeEnabled({ timeout: 5_000 })
    await expect(activeSwitch).toBeChecked({ timeout: 5_000 })

    await expect.poll(() => focusInsideDialog(page), {
      timeout: 15_000,
      message: 'opening New payment term should move focus into the dialog',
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
    // focusTrail reads the <label> text. The required asterisk is CSS
    // generated content, so the trail's name is "Name" (Playwright's
    // accessible name includes the asterisk).
    // USelect's trigger is a <button role="combobox"> with no aria-label.
    // focusTrail reports a <button> as "button" even when the attribute is
    // combobox, and it does not read a form-field label off a button, so
    // the stop name is the trigger text — the selected option "Net days" —
    // not the field label "Term type". The closed list's options are not
    // stops. Reka's bubble <select> is aria-hidden and tabindex -1.
    const termType = (stop: FocusStop) => stop.role === 'button' && stop.name === 'Net days'
    // Days until due is a UInput type="number" inside UFormField.
    // Playwright's role is spinbutton; focusTrail reports an <input> that
    // is not a radio or checkbox as "textbox" and reads the label. The hint
    // is not the stop name. On create the value is 30.
    const days = (stop: FocusStop) => stop.role === 'textbox' && stop.name === 'Days until due'
    // USwitch is a <button role="switch">. focusTrail reports a <button> as
    // "button" even when the attribute is switch. It reads aria-label, then
    // an <input>'s label, and does not read a form-field label off a button.
    // The help text under Active is not the stop name. The switch is enabled
    // and checked on create, so it is a stop.
    const active = (stop: FocusStop) => stop.role === 'button' && stop.name === 'Active'
    // focusTrail reads aria-label, then an <input>'s label, and does not read
    // a label off a <textarea>. Notes has no placeholder, so its stop name is
    // empty. Position tells it apart from any other empty stop.
    const notes = (stop: FocusStop, index: number) =>
      index === 5 && stop.role === 'textarea' && stop.name === ''

    // Template order for the create dialog (term type net_days). Due date is
    // v-if and is not in the DOM. There are no locale tabs. The dialog
    // chrome's Close control is first. The hidden submit button
    // (tabindex -1) is not a stop. Footer is Cancel, then Save. The list
    // table, the name buttons, Edit, Delete, pagination, and the edit
    // dialog are outside this cycle.
    const expected: ExpectedStop[] = [
      { label: 'Close', ok: button('Close') },
      { label: 'Name', ok: text('Name') },
      { label: 'Term type', ok: termType },
      { label: 'Days until due', ok: days },
      { label: 'Active', ok: active },
      { label: 'Notes', ok: notes },
      { label: 'Cancel', ok: button('Cancel') },
      { label: 'Save', ok: button('Save') },
    ]

    await trailFrom(page, () => dialog.getByRole('button', { name: 'Close', exact: true }).focus(), (trail) => {
      const cycle = cycleFrom(trail, button('Close'))
      expectCycle(cycle, expected)

      for (const hidden of [
        'Invoice is due this many days after the order (Net N).',
        'Inactive terms can\'t be chosen at checkout.',
        'Due on receipt',
        'Fixed date',
        'Due date',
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
    await expect(newTerm).toBeFocused({ timeout: 5_000 })
  })
})
