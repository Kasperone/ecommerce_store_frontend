// WCAG 2.4.3 Focus Order — the issue-gift-card dialog opened from
// /admin/gift-cards. This is the create dialog. The demo seed has no gift
// card, so the edit and adjust dialogs stay out of this cycle. Axe cannot
// verify tab order; this spec is the guardrail (see e2e/a11y/sweep.ts).
// The list filters, the empty state, the table, pagination, and the code
// panel stay out of this cycle. Do not submit.
import { expect, test, type Page } from '@playwright/test'
import { ApiClient } from '../fixtures/apiClient'
import { KNOWN_ADMIN } from '../fixtures/testUser'
import { collectFocusTrail, indexOfFocusStop, type FocusStop } from '../helpers/focusTrail'

test.use({ storageState: { cookies: [], origins: [] } })
test.setTimeout(120_000)

const DIALOG_TITLE = 'Issue gift card'

// Close, Initial value, Increment, Decrement, Currency (USD), Expires at,
// Recipient email, Email language (English), Linked customer ID, Increment,
// Decrement, Internal note, Cancel, Issue. That is 14 controls.
// Chromium tabs through each part of a datetime-local input while focus
// stays on that input, and focusTrail records the input once per part (7).
// One datetime field adds 6 extra recordings. The raw walk is 14 + 6 = 20,
// and one more step lands on Close again (21). repeatLimit sits above those
// 7 recordings (the helper throws when next >= repeatLimit). Increment
// appears twice in the cycle, under that cap. Collapse consecutive
// recordings of Expires at back to one stop. There is no type=date field.
const FORM_TAB_STEPS = 21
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

test.describe('Issue gift card dialog focus order', () => {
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

  test('opening the dialog moves focus inside, tabs the form in order, and Cancel restores Issue gift card @smoke', async ({ page }) => {
    await asAdmin(page)
    await page.goto('/admin/gift-cards')
    // 60s: the first hit on this admin route pays the Vite compile. The
    // list query and the dialog are client-gated, so a heading of
    // "Gift cards" is not ready. The create dialog does not need a row.
    const opener = page.getByRole('button', { name: 'Issue gift card', exact: true })
    await expect(opener).toBeVisible({ timeout: 60_000 })
    await page.waitForLoadState('networkidle', { timeout: 15_000 }).catch(() => {})
    await expect(page.getByText('No gift cards yet.', { exact: true })).toBeVisible({ timeout: 15_000 })

    const dialog = page.getByRole('dialog', { name: DIALOG_TITLE })
    await expect(async () => {
      await opener.click({ timeout: 5_000 })
      await expect(dialog).toBeVisible({ timeout: 2_000 })
    }).toPass({ timeout: 30_000 })

    // Playwright's accessible name includes the required asterisk. The field
    // is the ready signal before the trail. Create defaults: empty numbers,
    // empty text, USD, English. The code panel stays closed.
    const initialValue = dialog.getByRole('spinbutton', { name: 'Initial value*', exact: true })
    const expiresAt = dialog.getByRole('textbox', { name: 'Expires at', exact: true })
    const recipientEmail = dialog.getByRole('textbox', { name: 'Recipient email', exact: true })
    const userId = dialog.getByRole('spinbutton', { name: 'Linked customer ID', exact: true })
    const note = dialog.getByRole('textbox', { name: 'Internal note', exact: true })
    const selects = dialog.getByRole('combobox')
    const issueButton = dialog.getByRole('button', { name: 'Issue', exact: true })
    await expect(initialValue).toBeVisible({ timeout: 15_000 })
    await expect(initialValue).toBeEnabled({ timeout: 5_000 })
    await expect(initialValue).toHaveValue('', { timeout: 5_000 })
    await expect(selects).toHaveCount(2, { timeout: 5_000 })
    await expect(selects.nth(0)).toBeVisible({ timeout: 5_000 })
    await expect(selects.nth(0)).toContainText('USD', { timeout: 5_000 })
    await expect(expiresAt).toBeVisible({ timeout: 5_000 })
    await expect(expiresAt).toHaveValue('', { timeout: 5_000 })
    await expect(recipientEmail).toBeVisible({ timeout: 5_000 })
    await expect(recipientEmail).toHaveValue('', { timeout: 5_000 })
    await expect(selects.nth(1)).toBeVisible({ timeout: 5_000 })
    await expect(selects.nth(1)).toContainText('English', { timeout: 5_000 })
    await expect(userId).toBeVisible({ timeout: 5_000 })
    await expect(userId).toBeEnabled({ timeout: 5_000 })
    await expect(userId).toHaveValue('', { timeout: 5_000 })
    await expect(note).toBeVisible({ timeout: 5_000 })
    await expect(note).toHaveValue('', { timeout: 5_000 })
    // Null value: neither stepper is disabled. Do not click them.
    await expect(dialog.getByRole('button', { name: 'Increment', exact: true })).toHaveCount(2, { timeout: 5_000 })
    await expect(dialog.getByRole('button', { name: 'Decrement', exact: true })).toHaveCount(2, { timeout: 5_000 })
    for (const name of ['Increment', 'Decrement']) {
      const steppers = dialog.getByRole('button', { name, exact: true })
      await expect(steppers.nth(0)).toBeEnabled({ timeout: 5_000 })
      await expect(steppers.nth(1)).toBeEnabled({ timeout: 5_000 })
    }
    // Issue stays enabled. Validation runs on submit, and this spec does not click it.
    await expect(issueButton).toBeVisible({ timeout: 5_000 })
    await expect(issueButton).toBeEnabled({ timeout: 5_000 })
    await expect(page.getByTestId('gift-card-code-panel')).toHaveCount(0, { timeout: 5_000 })

    await expect.poll(() => focusInsideDialog(page), {
      timeout: 15_000,
      message: 'opening Issue gift card should move focus into the dialog',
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
    // generated content, so the trail's name is "Initial value".
    // USelect's trigger is a <button role="combobox"> with no aria-label.
    // focusTrail reports a <button> as "button" and the selected option.
    const currency = (stop: FocusStop) => stop.role === 'button' && stop.name === 'USD'
    const emailLanguage = (stop: FocusStop) => stop.role === 'button' && stop.name === 'English'
    // Internal note is a UTextarea with no placeholder. focusTrail does not
    // read a label off a <textarea>, so the stop name is empty.
    const internalNote = (stop: FocusStop, index: number) =>
      index === 11 && stop.role === 'textarea' && stop.name === ''

    // Template order. Each UInputNumber is the input, then Increment, then
    // Decrement. The dialog chrome's Close control is first. The hidden
    // submit button (tabindex -1) is not a stop. Footer is Cancel, then Issue.
    const expected: ExpectedStop[] = [
      { label: 'Close', ok: button('Close') },
      { label: 'Initial value', ok: text('Initial value') },
      { label: 'Initial value increment', ok: stepper('Increment', 2) },
      { label: 'Initial value decrement', ok: stepper('Decrement', 3) },
      { label: 'Currency', ok: currency },
      { label: 'Expires at', ok: text('Expires at') },
      { label: 'Recipient email', ok: text('Recipient email') },
      { label: 'Email language', ok: emailLanguage },
      { label: 'Linked customer ID', ok: text('Linked customer ID') },
      { label: 'Linked customer increment', ok: stepper('Increment', 9) },
      { label: 'Linked customer decrement', ok: stepper('Decrement', 10) },
      { label: 'Internal note', ok: internalNote },
      { label: 'Cancel', ok: button('Cancel') },
      { label: 'Issue', ok: button('Issue') },
    ]

    await trailFrom(page, () => dialog.getByRole('button', { name: 'Close', exact: true }).focus(), (trail) => {
      const cycle = cycleFrom(collapseConsecutive(trail), button('Close'))
      expectCycle(cycle, expected)

      for (const hidden of [
        'The starting balance, in the card\'s currency.',
        'A card is redeemable only on orders in its currency.',
        'Optional. Leave empty for no expiry.',
        'Optional. When set, the code is emailed to this address.',
        'Optional. Links the card to a customer account (informational — redemption stays by code).',
        'Currency',
        'Email language',
        'Internal note',
        'PLN',
        'EUR',
        'Polish',
        'Issue gift card',
        'Gift cards',
        'All',
        'All currencies',
        'Active',
        'Disabled',
        'Search',
        'Last 4 characters or recipient email',
        'Details',
        'No gift cards yet.',
        'Copy code',
        'Done',
        'Gift card issued',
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
    await expect(page.getByRole('dialog', { name: 'Gift card issued' })).toHaveCount(0, { timeout: 5_000 })
  })
})
