// WCAG 2.4.3 Focus Order — the new-company dialog opened from /admin/companies.
// This is the create dialog (openCreate sets the edited row to null). It is
// not the price-list dialog: the form contains a price-list select, and this
// spec never opens /admin/price-lists. Checkout, login, password recovery,
// personal sign-up, account profile, account security, the add-address
// dialog, the new-category dialog, the new-collection dialog, the new-product
// page, the product edit page, the variants section, the new-warehouse
// dialog, the new-tax-category dialog, the new-price-list dialog, the
// new-payment-term dialog, the new-coupon dialog, the new-banner dialog, and
// the new-campaign dialog already have their own specs. Axe cannot verify
// tab order; this spec is the guardrail (see e2e/a11y/sweep.ts). The edit
// dialog, the list table, the name buttons, Edit, Delete, the filters, and
// pagination stay out of this cycle. The other admin routes stay uncovered.
import { expect, test, type Page } from '@playwright/test'
import { ApiClient } from '../fixtures/apiClient'
import { KNOWN_ADMIN } from '../fixtures/testUser'
import { collectFocusTrail, indexOfFocusStop, type FocusStop } from '../helpers/focusTrail'

test.use({ storageState: { cookies: [], origins: [] } })
test.setTimeout(120_000)

const DIALOG_TITLE = 'New company'

// Close, Name, Tax ID, Status, Email, Phone, Account manager, Primary
// contact, Price list, Allow pay on account, Notes, Cancel, Save. That is
// 13 controls. Tab wraps on this trap, and one more step lands on Close
// again (14). Net terms starts off, so Payment term, Billing currency,
// Credit limit, Roles allowed to pay on account, and Auto-charge are not
// in the DOM.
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

test.describe('New-company dialog focus order', () => {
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

  test('opening the dialog moves focus inside, tabs the form in order, and Cancel restores New company @smoke', async ({ page }) => {
    await asAdmin(page)
    await page.goto('/admin/companies')
    // 60s: the first hit on this admin route pays the Vite compile. The
    // list query and the dialog are client-gated, so a heading of
    // "Companies (B2B)" is not ready.
    const opener = page.getByRole('button', { name: 'New company', exact: true })
    await expect(opener).toBeVisible({ timeout: 60_000 })
    await page.waitForLoadState('networkidle', { timeout: 15_000 }).catch(() => {})

    // The opener and the dialog share the accessible name "New company".
    // They are still separate locators.
    const dialog = page.getByRole('dialog', { name: DIALOG_TITLE })
    await expect(async () => {
      await opener.click({ timeout: 5_000 })
      await expect(dialog).toBeVisible({ timeout: 2_000 })
    }).toPass({ timeout: 30_000 })

    // Playwright's accessible name includes the required asterisk. The field
    // is the ready signal before the trail. Create defaults: pending, net
    // terms off, no primary contact, price list unset.
    const nameField = dialog.getByRole('textbox', { name: 'Name*', exact: true })
    const taxIdField = dialog.getByRole('textbox', { name: 'Tax ID', exact: true })
    const emailField = dialog.getByRole('textbox', { name: 'Email', exact: true })
    const phoneField = dialog.getByRole('textbox', { name: 'Phone', exact: true })
    const accountManagerField = dialog.getByRole('textbox', { name: 'Account manager', exact: true })
    const notesField = dialog.getByRole('textbox', { name: 'Notes', exact: true })
    const statusTrigger = dialog.getByRole('combobox').filter({ hasText: 'Pending' })
    const priceListTrigger = dialog.getByRole('combobox').filter({ hasText: 'None (catalog prices)' })
    const primaryContact = dialog.getByRole('button', { name: 'No primary contact', exact: true })
    const netTerms = dialog.getByRole('checkbox', { name: 'Allow pay on account (net terms)', exact: true })
    await expect(nameField).toBeVisible({ timeout: 15_000 })
    await expect(nameField).toBeEnabled({ timeout: 5_000 })
    await expect(nameField).toHaveValue('', { timeout: 5_000 })
    await expect(taxIdField).toHaveValue('', { timeout: 5_000 })
    await expect(emailField).toHaveValue('', { timeout: 5_000 })
    await expect(phoneField).toHaveValue('', { timeout: 5_000 })
    await expect(accountManagerField).toHaveValue('', { timeout: 5_000 })
    await expect(notesField).toHaveValue('', { timeout: 5_000 })
    await expect(statusTrigger).toBeVisible({ timeout: 5_000 })
    await expect(priceListTrigger).toBeVisible({ timeout: 5_000 })
    await expect(dialog.getByRole('combobox')).toHaveCount(2, { timeout: 5_000 })
    await expect(primaryContact).toBeVisible({ timeout: 5_000 })
    await expect(netTerms).toBeEnabled({ timeout: 5_000 })
    await expect(netTerms).not.toBeChecked({ timeout: 5_000 })

    await expect.poll(() => focusInsideDialog(page), {
      timeout: 15_000,
      message: 'opening New company should move focus into the dialog',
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
    // generated content, so the trail's name is "Name".
    // USelect's trigger is a <button role="combobox"> with no aria-label.
    // focusTrail reports a <button> as "button" and the selected option,
    // not the field label. Closed options are not stops.
    const status = (stop: FocusStop) => stop.role === 'button' && stop.name === 'Pending'
    const priceList = (stop: FocusStop) => stop.role === 'button' && stop.name === 'None (catalog prices)'
    // USelectMenu's closed trigger is named with its placeholder.
    const contact = (stop: FocusStop) => stop.role === 'button' && stop.name === 'No primary contact'
    // UCheckbox is a <button role="checkbox">. focusTrail reports a <button>
    // as "button" and reads the checkbox label. The hint is not the name.
    // Net terms is unchecked on create, so the conditional fields stay out.
    const netTermsStop = (stop: FocusStop) =>
      stop.role === 'button' && stop.name === 'Allow pay on account (net terms)'
    // Notes is a UTextarea with no placeholder. focusTrail does not read a
    // label off a <textarea>, so the stop name is empty.
    const notes = (stop: FocusStop, index: number) =>
      index === 10 && stop.role === 'textarea' && stop.name === ''

    const expected: ExpectedStop[] = [
      { label: 'Close', ok: button('Close') },
      { label: 'Name', ok: text('Name') },
      { label: 'Tax ID', ok: text('Tax ID') },
      { label: 'Status', ok: status },
      { label: 'Email', ok: text('Email') },
      { label: 'Phone', ok: text('Phone') },
      { label: 'Account manager', ok: text('Account manager') },
      { label: 'Primary contact', ok: contact },
      { label: 'Price list', ok: priceList },
      { label: 'Allow pay on account', ok: netTermsStop },
      { label: 'Notes', ok: notes },
      { label: 'Cancel', ok: button('Cancel') },
      { label: 'Save', ok: button('Save') },
    ]

    await trailFrom(page, () => dialog.getByRole('button', { name: 'Close', exact: true }).focus(), (trail) => {
      const cycle = cycleFrom(collapseConsecutive(trail), button('Close'))
      expectCycle(cycle, expected)

      for (const hidden of [
        'VAT / tax identification number.',
        'Internal owner for this account.',
        'The company customer who owns orders converted from its quotes.',
        'Negotiated B2B prices applied to this company\'s members at checkout.',
        'Active members can place orders on account — invoiced at checkout, paid later by bank transfer.',
        'Approved',
        'Rejected',
        'Payment term',
        'Billing currency',
        'Credit limit',
        'Roles allowed to pay on account',
        'Auto-charge on the due date',
        'Price list',
        'Primary contact',
        'Status',
        'Show popup',
        'Search',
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
