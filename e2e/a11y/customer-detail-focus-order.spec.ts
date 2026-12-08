// WCAG 2.4.3 Focus Order — the customer detail page.
// Opens the customer created by Playwright globalSetup
// (e2e-user@e2e.example.com). This spec does not create a customer.
// Notes, tags, and store-credit rows are absent. Add note and adjust
// credit are inline, so they stay in this page cycle. Delete confirms
// stay closed. Axe cannot verify tab order; this spec is the guardrail
// (see e2e/a11y/sweep.ts).
import { expect, test, type Page } from '@playwright/test'
import { ApiClient } from '../fixtures/apiClient'
import { KNOWN_ADMIN } from '../fixtures/testUser'
import { collectFocusTrail, indexOfFocusStop, type FocusStop } from '../helpers/focusTrail'

test.use({ storageState: { cookies: [], origins: [] } })
test.setTimeout(120_000)

// Back, New tag name, Add, Add note, Add note, Amount, Increment,
// Decrement, USD, Note, Apply adjustment, Unverify, Disable,
// Send password reset, View as customer. 15 controls. No date parts.
// maxSteps 15 records View as customer and does not record the sidebar.
// Each key is recorded once, so repeatLimit is 2.
const FORM_TAB_STEPS = 15
const REPEAT_LIMIT = 2

const SEEDED_EMAIL = 'e2e-user@e2e.example.com'

type ExpectedStop = {
  label: string
  ok: (stop: FocusStop, index: number) => boolean
}

function sequenceFromBack(
  trail: FocusStop[],
  back: (stop: FocusStop) => boolean,
  end: (stop: FocusStop) => boolean,
): FocusStop[] {
  const first = trail.findIndex(back)
  if (first === -1) return trail
  const last = trail.findIndex((stop, index) => index >= first && end(stop))
  return last === -1 ? trail.slice(first) : trail.slice(first, last + 1)
}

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

test.describe('Customer detail page focus order', () => {
  async function asAdmin(page: Page) {
    const api = await ApiClient.create()
    try {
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

  test('tabs the customer detail page in order from Back to customers through View as customer @smoke', async ({ page }) => {
    await asAdmin(page)
    await page.goto('/admin/customers')
    const opener = page.getByRole('main').getByRole('link', { name: SEEDED_EMAIL, exact: true })
    await expect(opener).toBeVisible({ timeout: 60_000 })
    await page.waitForLoadState('networkidle', { timeout: 15_000 }).catch(() => {})
    await opener.click()

    const main = page.getByRole('main')
    await expect(main.getByRole('heading', { name: 'E2E User', exact: true }))
      .toBeVisible({ timeout: 60_000 })
    await page.waitForLoadState('networkidle', { timeout: 15_000 }).catch(() => {})

    await expect(main.getByText('No tags.', { exact: true })).toBeVisible({ timeout: 60_000 })
    await expect(main.getByText('Add existing', { exact: true })).toHaveCount(0, { timeout: 5_000 })
    await expect(main.getByText('No notes yet.', { exact: true })).toBeVisible({ timeout: 60_000 })
    await expect(main.getByTestId('store-credit-no-balances')).toBeVisible({ timeout: 60_000 })
    await expect(main.getByText('No movements yet.', { exact: true })).toBeVisible({ timeout: 15_000 })
    await expect(page.getByRole('dialog')).toHaveCount(0)

    const tagName = main.getByRole('textbox', { name: 'New tag name', exact: true })
    const addTag = main.getByRole('button', { name: 'Add', exact: true })
    const noteBody = main.getByRole('textbox', { name: 'Add note', exact: true })
    const addNote = main.getByRole('button', { name: 'Add note', exact: true })
    const amount = main.getByRole('spinbutton', { name: 'Amount', exact: true })
    const currency = main.getByRole('combobox')
    const creditNote = main.getByRole('textbox', { name: 'Note', exact: true })
    const apply = main.getByRole('button', { name: 'Apply adjustment', exact: true })
    const unverify = main.getByRole('button', { name: 'Unverify', exact: true })
    const disable = main.getByRole('button', { name: 'Disable', exact: true })
    const sendReset = main.getByRole('button', { name: 'Send password reset', exact: true })
    const viewAs = main.getByRole('button', { name: 'View as customer', exact: true })

    await expect(tagName).toBeEnabled({ timeout: 15_000 })
    await expect(tagName).toHaveValue('', { timeout: 5_000 })
    // aria-disabled keeps the stop. Playwright treats that as not enabled.
    await expect(addTag).not.toHaveAttribute('disabled', { timeout: 5_000 })
    await expect(addTag).toHaveAttribute('aria-disabled', 'true', { timeout: 5_000 })
    await expect(noteBody).toBeEnabled({ timeout: 5_000 })
    await expect(noteBody).toHaveValue('', { timeout: 5_000 })
    await expect(addNote).not.toHaveAttribute('disabled', { timeout: 5_000 })
    await expect(addNote).toHaveAttribute('aria-disabled', 'true', { timeout: 5_000 })
    await expect(amount).toBeEnabled({ timeout: 15_000 })
    await expect(amount).toHaveValue('', { timeout: 5_000 })
    await expect(main.getByRole('combobox')).toHaveCount(1, { timeout: 5_000 })
    await expect(currency).toBeEnabled({ timeout: 5_000 })
    await expect(currency).toContainText('USD', { timeout: 5_000 })
    await expect(creditNote).toBeEnabled({ timeout: 5_000 })
    await expect(creditNote).toHaveValue('', { timeout: 5_000 })
    await expect(apply).not.toHaveAttribute('disabled', { timeout: 5_000 })
    await expect(apply).toHaveAttribute('aria-disabled', 'true', { timeout: 5_000 })
    await expect(unverify).toBeEnabled({ timeout: 5_000 })
    await expect(disable).toBeEnabled({ timeout: 5_000 })
    await expect(sendReset).toBeEnabled({ timeout: 5_000 })
    await expect(viewAs).toBeEnabled({ timeout: 5_000 })
    await expect(main.getByRole('button', { name: 'Unlock', exact: true })).toHaveCount(0)

    const button = (name: string) => (stop: FocusStop) => stop.role === 'button' && stop.name === name
    const text = (name: string) => (stop: FocusStop) => stop.role === 'textbox' && stop.name === name
    const back = (stop: FocusStop) => stop.role === 'link' && stop.name === 'Back to customers'
    const viewAsStop = button('View as customer')
    const addNoteField = (stop: FocusStop) => stop.role === 'textarea' && stop.name === 'Add note'
    const currencyStop = (stop: FocusStop) => stop.role === 'button' && stop.name === 'USD'
    const stepper = (name: string, at: number) => (stop: FocusStop, index: number) =>
      index === at && stop.role === 'button' && stop.name === name

    const expected: ExpectedStop[] = [
      { label: 'Back to customers', ok: back },
      { label: 'New tag name', ok: text('New tag name') },
      { label: 'Add', ok: button('Add') },
      { label: 'Add note field', ok: addNoteField },
      { label: 'Add note', ok: button('Add note') },
      { label: 'Amount', ok: text('Amount') },
      { label: 'Amount increment', ok: stepper('Increment', 6) },
      { label: 'Amount decrement', ok: stepper('Decrement', 7) },
      { label: 'Currency', ok: currencyStop },
      { label: 'Note', ok: text('Note') },
      { label: 'Apply adjustment', ok: button('Apply adjustment') },
      { label: 'Unverify', ok: button('Unverify') },
      { label: 'Disable', ok: button('Disable') },
      { label: 'Send password reset', ok: button('Send password reset') },
      { label: 'View as customer', ok: viewAsStop },
    ]

    await trailFrom(
      page,
      () => main.getByRole('link', { name: 'Back to customers', exact: true }).focus(),
      (trail) => {
        const sequence = collapseConsecutive(sequenceFromBack(trail, back, viewAsStop))
        expectOrder(sequence, expected)

        for (const hidden of [
          'Add an internal note about this customer…',
          'Signed amount: positive grants credit, negative claws it back. Every movement lands in the ledger.',
          'Currency',
          'Show popup',
          'PLN',
          'EUR',
          'Edit note',
          'Delete note',
          'Unlock',
          'Verify',
          'Enable',
          'Close',
          'Manage tags',
          'Switch language',
          'Back to store',
          'Admin Dashboard',
        ]) {
          expect(
            sequence.filter(stop => stop.name === hidden),
            `${hidden} is outside this page cycle: ${JSON.stringify(sequence)}`,
          ).toEqual([])
        }
        expect(
          sequence.filter(stop => stop.role === 'combobox'),
          `bubble select must stay out of the trail: ${JSON.stringify(sequence)}`,
        ).toEqual([])
      },
    )
  })
})
