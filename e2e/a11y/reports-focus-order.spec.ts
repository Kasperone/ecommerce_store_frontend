// WCAG 2.4.3 Focus Order — the reports page (/admin/reports).
// Page cycle inside the admin layout's <main>. Sidebar, navbar, language,
// color mode, and the exit link sit outside that landmark. Axe cannot verify
// tab order; this spec is the guardrail (see e2e/a11y/sweep.ts).
// Empty range: no orders, so the chart note, both "No sales" notes, and the
// refunds note are showing. The currency picker, bar chart, and product
// links are not rendered. The EU progressbar has no tabindex. This spec
// does not type, change a filter, or press Export CSV.
import { expect, test, type Page } from '@playwright/test'
import { ApiClient } from '../fixtures/apiClient'
import { KNOWN_ADMIN } from '../fixtures/testUser'
import { collectFocusTrail, indexOfFocusStop, type FocusStop } from '../helpers/focusTrail'

test.use({ storageState: { cookies: [], origins: [] } })
test.setTimeout(120_000)

// From (type=date, 4 recordings), To (type=date, 4), Daily (1), Export CSV (1).
// Logical controls: 4. Extra date parts: (4 - 1) * 2 = 6. Raw pass: 4 + 6 = 10.
// The last recording is Export CSV. The next Tab leaves main and is not recorded.
const PAGE_TAB_STEPS = 10
// Four identical date recordings stay under this cap (throw at the 5th).
// The once-check runs after consecutive collapse and still rejects a later repeat.
const REPEAT_LIMIT = 5

type ExpectedStop = {
  label: string
  ok: (stop: FocusStop, index: number) => boolean
}

function sequenceThrough(
  trail: FocusStop[],
  start: (stop: FocusStop) => boolean,
  end: (stop: FocusStop) => boolean,
): FocusStop[] {
  const first = trail.findIndex(start)
  if (first === -1) return trail
  const last = trail.findIndex((stop, index) => index >= first && end(stop))
  return last === -1 ? trail.slice(first) : trail.slice(first, last + 1)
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
    validate(await collectFocusTrail(page, { maxSteps: PAGE_TAB_STEPS, repeatLimit: REPEAT_LIMIT }))
  }).toPass({ timeout: 15_000 })
}

test.describe('Reports page focus order', () => {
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

  test('tabs the reports page from From through Export CSV @smoke', async ({ page }) => {
    await asAdmin(page)
    await page.goto('/admin/reports')
    const main = page.getByRole('main')
    // 60s: the first hit on this admin route pays the Vite compile.
    const from = main.getByLabel('From', { exact: true })
    const to = main.getByLabel('To', { exact: true })
    await expect(from).toBeVisible({ timeout: 60_000 })
    await expect(from).toBeEnabled({ timeout: 5_000 })
    await expect(to).toBeVisible({ timeout: 15_000 })
    await expect(to).toBeEnabled({ timeout: 5_000 })
    await expect(main.getByRole('heading', { name: 'Reports', exact: true })).toBeVisible({ timeout: 5_000 })
    await page.waitForLoadState('networkidle', { timeout: 15_000 }).catch(() => {})

    // Settled empty range: the control set inside main is final.
    await expect(main.getByText('No revenue in this date range.', { exact: true })).toBeVisible({ timeout: 15_000 })
    await expect(main.getByText('No sales in this date range.', { exact: true })).toHaveCount(2, { timeout: 15_000 })
    await expect(main.getByText('No refunds in this date range.', { exact: true })).toBeVisible({ timeout: 15_000 })
    await expect(main.locator('input[type="date"]')).toHaveCount(2, { timeout: 5_000 })
    const granularity = main.getByRole('combobox')
    await expect(granularity).toHaveCount(1, { timeout: 5_000 })
    await expect(granularity).toContainText('Daily', { timeout: 5_000 })
    const exportCsv = main.getByRole('button', { name: 'Export CSV', exact: true })
    await expect(exportCsv).toBeVisible({ timeout: 5_000 })
    await expect(exportCsv).toBeEnabled({ timeout: 5_000 })
    await expect(main.getByRole('button')).toHaveCount(1, { timeout: 5_000 })
    await expect(main.getByRole('link')).toHaveCount(0, { timeout: 5_000 })

    const button = (name: string) => (stop: FocusStop) => stop.role === 'button' && stop.name === name
    const text = (name: string) => (stop: FocusStop) => stop.role === 'textbox' && stop.name === name
    // focusTrail forces <input type="date"> to "textbox" and reads aria-label.
    // Both date fields set aria-label to the field label ("From", "To").
    // USelect's trigger is a <button role="combobox">. focusTrail reports a
    // <button> as "button" and does not read a form-field label off a button,
    // so the stop name is the selected option "Daily". The closed options are
    // not stops. Reka's bubble <select> is aria-hidden and tabindex -1.
    const fromStop = text('From')
    const exportStop = button('Export CSV')

    const expected: ExpectedStop[] = [
      { label: 'From', ok: fromStop },
      { label: 'To', ok: text('To') },
      { label: 'Granularity', ok: button('Daily') },
      { label: 'Export CSV', ok: exportStop },
    ]

    await trailFrom(page, () => from.focus(), (trail) => {
      const sequence = collapseConsecutive(sequenceThrough(trail, fromStop, exportStop))
      expectOrder(sequence, expected)

      for (const hidden of [
        'Granularity',
        'Weekly',
        'Monthly',
        'day',
        'week',
        'month',
        'Chart currency',
        'Show popup',
        'Exporting…',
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
      expect(
        sequence.filter(stop => stop.role === 'link'),
        `product links must stay out of the empty reports trail: ${JSON.stringify(sequence)}`,
      ).toEqual([])
    })
  })
})
