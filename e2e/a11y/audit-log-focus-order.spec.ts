// WCAG 2.4.3 Focus Order — the audit log page (/admin/audit-log).
// Page cycle inside the admin layout's <main>, empty state. The demo seed
// has no audit events. This spec does not create an event, change a filter,
// or open the payload dialog. The Details row action is not rendered, so
// that dialog stays out of this cycle. Sidebar and navbar sit outside main.
// Axe cannot verify tab order; this spec is the guardrail (see
// e2e/a11y/sweep.ts).
import { expect, test, type Page } from '@playwright/test'
import { ApiClient } from '../fixtures/apiClient'
import { KNOWN_ADMIN } from '../fixtures/testUser'
import { collectFocusTrail, indexOfFocusStop, type FocusStop } from '../helpers/focusTrail'

test.use({ storageState: { cookies: [], origins: [] } })
test.setTimeout(120_000)

// All resources, then All actions. Two buttons, one recording each.
// Raw pass: 1 + 1 = 2. The next Tab leaves main and is not recorded.
const PAGE_TAB_STEPS = 2
// No date or datetime-local field. Keep the helper's trap cap.
// Consecutive collapse does not merge these two different names.
const REPEAT_LIMIT = 6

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

test.describe('Audit log page focus order', () => {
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

  test('tabs the empty audit log from All resources through All actions @smoke', async ({ page }) => {
    await asAdmin(page)
    await page.goto('/admin/audit-log')
    const main = page.getByRole('main')
    const combos = main.getByRole('combobox')
    const resource = combos.nth(0)
    const action = combos.nth(1)
    // 60s: the first hit on this admin route pays the Vite compile.
    await expect(resource).toBeVisible({ timeout: 60_000 })
    await expect(main.getByRole('heading', { name: 'Audit Log', exact: true })).toBeVisible({ timeout: 5_000 })
    await page.waitForLoadState('networkidle', { timeout: 15_000 }).catch(() => {})

    await expect(combos).toHaveCount(2, { timeout: 15_000 })
    await expect(resource).toContainText('All resources', { timeout: 5_000 })
    await expect(action).toBeVisible({ timeout: 5_000 })
    await expect(action).toContainText('All actions', { timeout: 5_000 })
    await expect(main.getByText('No admin actions recorded yet.', { exact: true })).toBeVisible({ timeout: 15_000 })
    await expect(main.getByText('No audit events match this filter.', { exact: true })).toHaveCount(0, { timeout: 5_000 })
    await expect(main.getByRole('button', { name: 'Details', exact: true })).toHaveCount(0, { timeout: 5_000 })
    await expect(main.getByRole('button')).toHaveCount(0, { timeout: 5_000 })
    await expect(main.getByRole('link')).toHaveCount(0, { timeout: 5_000 })
    await expect(page.getByRole('dialog', { name: 'Change details' })).toBeHidden({ timeout: 5_000 })

    const button = (name: string) => (stop: FocusStop) => stop.role === 'button' && stop.name === name
    // USelect's trigger is a <button role="combobox"> with no aria-label.
    // focusTrail reports a <button> as "button" and does not read a
    // form-field label off a button, so the stop name is the selected
    // option. Defaults are "All resources" and "All actions". The closed
    // options are not stops. Reka's bubble <select> is aria-hidden and
    // tabindex -1.
    const resourceStop = button('All resources')
    const actionStop = button('All actions')

    const expected: ExpectedStop[] = [
      { label: 'Resource', ok: resourceStop },
      { label: 'Action', ok: actionStop },
    ]

    await trailFrom(page, () => resource.focus(), (trail) => {
      const sequence = collapseConsecutive(sequenceThrough(trail, resourceStop, actionStop))
      expectOrder(sequence, expected)

      for (const hidden of [
        'Resource',
        'Action',
        'Show popup',
        'Details',
        'Change details',
        'Close',
        'Product',
        'Product image',
        'Category',
        'Order',
        'Customer',
        'Customer note',
        'Customer tag',
        'Tag',
        'Inventory',
        'Review',
        'Created',
        'Updated',
        'Deleted',
        'Impersonated',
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
        `links must stay out of the empty audit log trail: ${JSON.stringify(sequence)}`,
      ).toEqual([])
    })
  })
})
