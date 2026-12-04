// WCAG 2.4.3 Focus Order — the new-tax-category dialog opened from
// /admin/tax. This is not the product-category dialog: that one lives on
// /admin/categories and is covered by category-focus-order.spec.ts.
// Checkout is covered by checkout-focus-order.spec.ts; login, password
// recovery, personal sign-up, account profile, and account security by
// auth-focus-order.spec.ts; the add-address dialog by
// address-focus-order.spec.ts; the new-collection dialog by
// collection-focus-order.spec.ts; the new-product page by
// product-focus-order.spec.ts; the product edit page by
// product-edit-focus-order.spec.ts; the variant matrix on that page by
// product-variants-focus-order.spec.ts; the new-warehouse dialog by
// warehouse-focus-order.spec.ts. Axe cannot verify tab order; this spec is
// the guardrail (see e2e/a11y/sweep.ts). The edit dialog, the add-rate
// dialog, the category table, the rates table, and the window.confirm
// deletes stay out of this cycle. The other admin routes stay uncovered.
import { expect, test, type Page } from '@playwright/test'
import { ApiClient } from '../fixtures/apiClient'
import { KNOWN_ADMIN } from '../fixtures/testUser'
import { collectFocusTrail, indexOfFocusStop, type FocusStop } from '../helpers/focusTrail'

test.use({ storageState: { cookies: [], origins: [] } })
test.setTimeout(120_000)

const DIALOG_TITLE = 'New tax category'

// Close, Code, Name, Name (Polish), Default category, Cancel, Save.
// Tab wraps on this short trap, and collectFocusTrail throws when one stop
// repeats 6 times (in nuxt dev a longer walk can also enter the devtools
// frame). Eight steps is one cycle from Close through Save and the repeated
// Close.
const FORM_TAB_STEPS = 8

type ExpectedStop = {
  label: string
  ok: (stop: FocusStop) => boolean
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

test.describe('New-tax-category dialog focus order', () => {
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

  test('opening the dialog moves focus inside, tabs the form in order, and Cancel restores New category @smoke', async ({ page }) => {
    await asAdmin(page)
    await page.goto('/admin/tax')
    // 60s: the first hit on this admin route pays the Vite compile. The
    // category query and the dialog are client-gated, so a heading of
    // "Tax" is not ready.
    const newCategory = page.getByRole('button', { name: 'New category', exact: true })
    await expect(newCategory).toBeVisible({ timeout: 60_000 })
    await page.waitForLoadState('networkidle', { timeout: 15_000 }).catch(() => {})

    // The opener is "New category"; the dialog is "New tax category".
    const dialog = page.getByRole('dialog', { name: DIALOG_TITLE })
    await expect(async () => {
      await newCategory.click({ timeout: 5_000 })
      await expect(dialog).toBeVisible({ timeout: 2_000 })
    }).toPass({ timeout: 30_000 })
    // Playwright's accessible name includes the required asterisk. The field
    // is the ready signal before the trail; the create dialog opens empty
    // even when seeded categories (STANDARD, REDUCED_8) are already on the page.
    const codeField = dialog.getByRole('textbox', { name: 'Code*', exact: true })
    const nameField = dialog.getByRole('textbox', { name: 'Name*', exact: true })
    await expect(codeField).toBeVisible({ timeout: 15_000 })
    await expect(codeField).toBeEnabled({ timeout: 5_000 })
    await expect(codeField).toHaveValue('', { timeout: 5_000 })
    await expect(nameField).toHaveValue('', { timeout: 5_000 })

    await expect.poll(() => focusInsideDialog(page), {
      timeout: 15_000,
      message: 'opening New tax category should move focus into the dialog',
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
    // generated content, so the trail's name is "Code" / "Name" (Playwright's
    // accessible name includes the asterisk). Name (Polish) is not required.
    // USwitch is a <button role="switch">. focusTrail reports a <button> as
    // "button" even when the attribute is switch. It reads aria-label, then
    // an <input>'s label, and does not read a form-field label off a button.
    // The help text under Code and Default category is not the stop name.
    // The switch is enabled on create, so it is a stop. Code is enabled on
    // create; the disabled code field exists only on the edit dialog.
    const defaultCategory = (stop: FocusStop) =>
      stop.role === 'button' && stop.name === 'Default category'

    // Template order for the empty create dialog. There are no locale tabs.
    // Name (Polish) is a real field, not a hidden pane. The dialog chrome's
    // Close control is first. The hidden submit button (tabindex -1) is not
    // a stop. Footer is Cancel, then Save. The category table, the rates
    // table, Add rate, Edit category, Delete category, Edit rate, and Delete
    // rate are outside this cycle.
    const expected: ExpectedStop[] = [
      { label: 'Close', ok: button('Close') },
      { label: 'Code', ok: text('Code') },
      { label: 'Name', ok: text('Name') },
      { label: 'Name (Polish)', ok: text('Name (Polish)') },
      { label: 'Default category', ok: defaultCategory },
      { label: 'Cancel', ok: button('Cancel') },
      { label: 'Save', ok: button('Save') },
    ]

    await trailFrom(page, () => dialog.getByRole('button', { name: 'Close', exact: true }).focus(), (trail) => {
      const cycle = cycleFrom(trail, button('Close'))
      expectCycle(cycle, expected)

      for (const hidden of [
        'A stable identifier (e.g. STANDARD, REDUCED_8). Cannot be changed later.',
        'The category assigned to products that don\'t pick one. Exactly one category is the default.',
        'Code cannot be changed after creation.',
        'Add rate',
        'Edit category',
        'Delete category',
        'Edit rate',
        'Delete rate',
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
    })

    await expect.poll(() => focusInsideDialog(page), {
      timeout: 5_000,
      message: 'focus should still be inside the dialog after tabbing the form',
    }).toBe(true)

    await dialog.getByRole('button', { name: 'Cancel', exact: true }).click()
    await expect(dialog).toBeHidden({ timeout: 5_000 })
    await expect(newCategory).toBeFocused({ timeout: 5_000 })
  })
})
