// WCAG 2.4.3 Focus Order — the new-draft-order page (/admin/draft-orders/new).
// Checkout, login, password recovery, personal sign-up, account profile,
// account security, the add-address dialog, the new-category dialog, the
// new-collection dialog, the new-product page, the product edit page, the
// variants section, the new-warehouse dialog, the new-tax-category dialog,
// the add-tax-rate dialog, the new-price-list dialog, the new-payment-term
// dialog, the new-coupon dialog, the new-banner dialog, the new-campaign
// dialog, the new-company dialog, the new-segment dialog, and the three
// shipping create dialogs already have their own specs. Axe cannot verify
// tab order; this spec is the guardrail (see e2e/a11y/sweep.ts). The
// draft-order detail page, the convert dialog, and the delete confirm stay
// out of this cycle.
import { expect, test, type Page } from '@playwright/test'
import { ApiClient } from '../fixtures/apiClient'
import { KNOWN_ADMIN } from '../fixtures/testUser'
import { collectFocusTrail, indexOfFocusStop, type FocusStop } from '../helpers/focusTrail'

test.use({ storageState: { cookies: [], origins: [] } })
test.setTimeout(120_000)

// Back, Currency (the USD option), Customer email, Notes, Cancel, Create
// draft order. This is a page in the admin layout, not a trapped dialog:
// the next Tab after Create enters the sidebar. Six controls, no
// datetime-local (7 parts) and no date (4 parts):
// 6 + 0 + 0 = 6 raw recordings.
// collapseConsecutive removes 0 consecutive duplicates, so the asserted
// length stays 6. maxSteps is that one pass from Back through Create.
// The highest count of one role|name|testId key in the pass is 1, so
// repeatLimit is 2.
const FORM_TAB_STEPS = 6
const REPEAT_LIMIT = 2

type ExpectedStop = {
  label: string
  ok: (stop: FocusStop, index: number) => boolean
}

function sequenceFromBack(
  trail: FocusStop[],
  back: (stop: FocusStop) => boolean,
  create: (stop: FocusStop) => boolean,
): FocusStop[] {
  const first = trail.findIndex(back)
  if (first === -1) return trail
  const end = trail.findIndex((stop, index) => index >= first && create(stop))
  return end === -1 ? trail.slice(first) : trail.slice(first, end + 1)
}

// Identical means role, name, and test id. Collapse only consecutive repeats.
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

function expectOrder(sequence: FocusStop[], expected: ExpectedStop[]) {
  const rendered = JSON.stringify(sequence)
  expect(sequence, `sequence length (${rendered})`).toHaveLength(expected.length)
  for (let index = 0; index < expected.length; index++) {
    const item = expected[index]!
    const at = indexOfFocusStop(sequence, item.ok)
    expect(at, `${item.label} missing from ${rendered}`).toBe(index)
    expect(
      sequence.filter(item.ok),
      `${item.label} should appear once: ${rendered}`,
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

test.describe('New-draft-order page focus order', () => {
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

  test('tabs the new-draft-order form in order from Back to draft orders through Create draft order @smoke', async ({ page }) => {
    await asAdmin(page)
    await page.goto('/admin/draft-orders/new')
    // 60s: the first hit on this admin route pays the Vite compile. The
    // ready signal is the first control inside <main>, not the heading.
    const main = page.getByRole('main')
    const backLink = main.getByRole('link', { name: 'Back to draft orders', exact: true })
    await expect(backLink).toBeVisible({ timeout: 60_000 })
    await page.waitForLoadState('networkidle', { timeout: 15_000 }).catch(() => {})
    await expect(main.getByRole('heading', { name: 'New draft order', exact: true }))
      .toBeVisible({ timeout: 15_000 })

    // Create defaults: USD selected, email empty, notes empty, submit enabled.
    // Playwright exposes the select trigger as a combobox. Its accessible
    // name comes from the label; the assertion checks the visible option.
    const currencyTrigger = main.getByRole('combobox')
    const emailField = main.getByRole('textbox', { name: 'Customer email', exact: true })
    const notesField = main.getByRole('textbox', { name: 'Notes', exact: true })
    const cancelLink = main.getByRole('link', { name: 'Cancel', exact: true })
    const createButton = main.getByRole('button', { name: 'Create draft order', exact: true })
    await expect(currencyTrigger).toBeVisible({ timeout: 15_000 })
    await expect(currencyTrigger).toBeEnabled({ timeout: 5_000 })
    await expect(currencyTrigger).toContainText('USD', { timeout: 5_000 })
    await expect(main.getByRole('combobox')).toHaveCount(1, { timeout: 5_000 })
    await expect(emailField).toBeVisible({ timeout: 5_000 })
    await expect(emailField).toBeEnabled({ timeout: 5_000 })
    await expect(emailField).toHaveValue('', { timeout: 5_000 })
    await expect(notesField).toBeVisible({ timeout: 5_000 })
    await expect(notesField).toBeEnabled({ timeout: 5_000 })
    await expect(notesField).toHaveValue('', { timeout: 5_000 })
    await expect(cancelLink).toBeVisible({ timeout: 5_000 })
    await expect(cancelLink).toBeEnabled({ timeout: 5_000 })
    await expect(createButton).toBeVisible({ timeout: 5_000 })
    await expect(createButton).toBeEnabled({ timeout: 5_000 })

    const button = (name: string) => (stop: FocusStop) => stop.role === 'button' && stop.name === name
    const text = (name: string) => (stop: FocusStop) => stop.role === 'textbox' && stop.name === name
    // UButton :to renders an <a>. focusTrail reports an anchor as "link".
    const back = (stop: FocusStop) => stop.role === 'link' && stop.name === 'Back to draft orders'
    const cancel = (stop: FocusStop) => stop.role === 'link' && stop.name === 'Cancel'
    const create = button('Create draft order')
    // USelect's trigger is a <button role="combobox"> with no aria-label.
    // focusTrail reports a <button> as "button" and does not read a
    // form-field label off a button, so the stop name is the selected
    // option "USD", not "Currency".
    const currency = (stop: FocusStop) => stop.role === 'button' && stop.name === 'USD'
    // UTextarea has no aria-label and no placeholder. focusTrail does not
    // read a <textarea> label, so the stop name is empty. Index pins it.
    const notes = (stop: FocusStop, index: number) =>
      index === 3 && stop.role === 'textarea' && stop.name === ''

    // Template order inside <main>. The error alert is absent. Sidebar and
    // navbar chrome sit outside <main> and outside this slice.
    const expected: ExpectedStop[] = [
      { label: 'Back to draft orders', ok: back },
      { label: 'Currency', ok: currency },
      { label: 'Customer email', ok: text('Customer email') },
      { label: 'Notes', ok: notes },
      { label: 'Cancel', ok: cancel },
      { label: 'Create draft order', ok: create },
    ]

    await trailFrom(page, () => backLink.focus(), (trail) => {
      const sequence = collapseConsecutive(sequenceFromBack(trail, back, create))
      expectOrder(sequence, expected)

      for (const hidden of [
        'Currency',
        'PLN',
        'EUR',
        'Notes',
        'Pinned at creation — every price on this draft uses it.',
        'Optional. The order confirmation goes here unless a registered customer is linked later.',
        'Pick the currency (it cannot be changed later), optionally set the customer email, then add line items.',
        'Show popup',
        'Close',
        'Enter a valid email address.',
        'Could not save changes',
        'Could not save changes. Please check the form and try again.',
        'Admin Dashboard',
        'Switch language',
        'Back to store',
      ]) {
        expect(
          sequence.filter(stop => stop.name === hidden),
          `${hidden} is not part of the visible tab order: ${JSON.stringify(sequence)}`,
        ).toEqual([])
      }
      expect(
        sequence.filter(stop => stop.role === 'combobox'),
        `bubble select must stay out of the trail: ${JSON.stringify(sequence)}`,
      ).toEqual([])
    })
  })
})
