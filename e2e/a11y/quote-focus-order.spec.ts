// WCAG 2.4.3 Focus Order — the new-quote page (/admin/quotes/new).
// Create defaults only. The quote detail page and its dialogs need a
// quote the demo seed does not have, so they stay out of this cycle.
// Axe cannot verify tab order; this spec is the guardrail (see
// e2e/a11y/sweep.ts). Do not submit.
import { expect, test, type Page } from '@playwright/test'
import { ApiClient } from '../fixtures/apiClient'
import { KNOWN_ADMIN } from '../fixtures/testUser'
import { collectFocusTrail, indexOfFocusStop, type FocusStop } from '../helpers/focusTrail'

test.use({ storageState: { cookies: [], origins: [] } })
test.setTimeout(120_000)

// 16 collapsed stops. type=date records 4 consecutive parts, so the raw
// pass is 16 + 3 = 19. maxSteps 19 ends on Create quote. The date key is
// recorded 4 times, so repeatLimit is 5. No datetime-local.
const FORM_TAB_STEPS = 19
const REPEAT_LIMIT = 5

type ExpectedStop = {
  label: string
  ok: (stop: FocusStop, index: number) => boolean
}

function sequenceFrom(
  trail: FocusStop[],
  start: (stop: FocusStop) => boolean,
  end: (stop: FocusStop) => boolean,
): FocusStop[] {
  const first = trail.findIndex(start)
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

test.describe('New-quote page focus order', () => {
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

  test('tabs the new-quote form in order from Back to quotes through Create quote @smoke', async ({ page }) => {
    await asAdmin(page)
    await page.goto('/admin/quotes/new')
    const main = page.getByRole('main')
    const company = main.getByRole('button', { name: 'Select a company', exact: true })
    await expect(company).toBeVisible({ timeout: 60_000 })
    await expect(main.getByRole('heading', { name: 'New quote', exact: true })).toBeVisible({ timeout: 15_000 })
    await page.waitForLoadState('networkidle', { timeout: 15_000 }).catch(() => {})

    const currency = main.getByRole('combobox')
    const validUntil = main.getByRole('textbox', { name: 'Valid until', exact: true })
    const notes = main.getByRole('textbox', { name: 'Notes', exact: true })
    const description = main.getByRole('textbox', { name: 'Description', exact: true })
    const quantity = main.getByRole('spinbutton', { name: 'Qty', exact: true })
    const unitPrice = main.getByRole('spinbutton', { name: 'Unit price', exact: true })
    await expect(company).toBeEnabled({ timeout: 5_000 })
    await expect(currency).toBeVisible({ timeout: 5_000 })
    await expect(currency).toContainText('USD', { timeout: 5_000 })
    await expect(main.getByRole('combobox')).toHaveCount(1, { timeout: 5_000 })
    await expect(validUntil).toBeVisible({ timeout: 5_000 })
    await expect(validUntil).toHaveValue('', { timeout: 5_000 })
    await expect(notes).toBeVisible({ timeout: 5_000 })
    await expect(notes).toHaveValue('', { timeout: 5_000 })
    await expect(description).toBeVisible({ timeout: 5_000 })
    await expect(description).toHaveValue('', { timeout: 5_000 })
    await expect(quantity).toBeVisible({ timeout: 5_000 })
    await expect(quantity).toHaveValue('1', { timeout: 5_000 })
    await expect(unitPrice).toBeVisible({ timeout: 5_000 })
    await expect(unitPrice).toHaveValue('0', { timeout: 5_000 })
    await expect(main.getByRole('button', { name: 'Increment', exact: true })).toHaveCount(2, { timeout: 5_000 })
    await expect(main.getByRole('button', { name: 'Decrement', exact: true })).toHaveCount(2, { timeout: 5_000 })
    for (const name of ['Decrement']) {
      const steppers = main.getByRole('button', { name, exact: true })
      await expect(steppers.nth(0)).toHaveAttribute('aria-disabled', 'true', { timeout: 5_000 })
      await expect(steppers.nth(1)).toHaveAttribute('aria-disabled', 'true', { timeout: 5_000 })
    }
    await expect(main.getByRole('button', { name: 'Remove line', exact: true })).toBeVisible({ timeout: 5_000 })
    await expect(main.getByRole('button', { name: 'Add line', exact: true })).toBeVisible({ timeout: 5_000 })
    await expect(main.getByRole('button', { name: 'Cancel', exact: true })).toBeEnabled({ timeout: 5_000 })
    await expect(main.getByRole('button', { name: 'Create quote', exact: true })).toBeEnabled({ timeout: 5_000 })

    const button = (name: string) => (stop: FocusStop) => stop.role === 'button' && stop.name === name
    const text = (name: string) => (stop: FocusStop) => stop.role === 'textbox' && stop.name === name
    const stepper = (name: string, at: number) => (stop: FocusStop, index: number) =>
      index === at && stop.role === 'button' && stop.name === name
    const back = (stop: FocusStop) => stop.role === 'link' && stop.name === 'Back to quotes'
    const create = button('Create quote')
    const companyStop = (stop: FocusStop) => stop.role === 'button' && stop.name === 'Select a company'
    const currencyStop = (stop: FocusStop) => stop.role === 'button' && stop.name === 'USD'
    const notesStop = (stop: FocusStop, index: number) =>
      index === 4 && stop.role === 'textarea' && stop.name === ''

    const expected: ExpectedStop[] = [
      { label: 'Back to quotes', ok: back },
      { label: 'Company', ok: companyStop },
      { label: 'Currency', ok: currencyStop },
      { label: 'Valid until', ok: text('Valid until') },
      { label: 'Notes', ok: notesStop },
      { label: 'Description', ok: text('Description') },
      { label: 'Qty', ok: text('Qty') },
      { label: 'Quantity increment', ok: stepper('Increment', 7) },
      { label: 'Quantity decrement', ok: stepper('Decrement', 8) },
      { label: 'Unit price', ok: text('Unit price') },
      { label: 'Unit price increment', ok: stepper('Increment', 10) },
      { label: 'Unit price decrement', ok: stepper('Decrement', 11) },
      { label: 'Remove line', ok: button('Remove line') },
      { label: 'Add line', ok: button('Add line') },
      { label: 'Cancel', ok: button('Cancel') },
      { label: 'Create quote', ok: create },
    ]

    await trailFrom(
      page,
      () => main.getByRole('link', { name: 'Back to quotes', exact: true }).focus(),
      (trail) => {
        const sequence = collapseConsecutive(sequenceFrom(trail, back, create))
        expectOrder(sequence, expected)

        for (const hidden of [
          'Company',
          'Currency',
          'Optional. The date this quote expires.',
          'Line items',
          'Line total',
          'Subtotal',
          'e.g. Consulting — 10 hours',
          'Show popup',
          'PLN',
          'EUR',
          'Notes',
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
      },
    )
  })
})
