// WCAG 2.4.3 Focus Order — the staff role dialog opened from /admin/staff.
// Edits the existing e2e-admin@e2e.example.com row. The list, search, and
// other Edit role buttons stay out of this cycle. Axe cannot verify tab
// order; this spec is the guardrail (see e2e/a11y/sweep.ts). Do not submit.
import { expect, test, type Page } from '@playwright/test'
import { ApiClient } from '../fixtures/apiClient'
import { KNOWN_ADMIN } from '../fixtures/testUser'
import { collectFocusTrail, indexOfFocusStop, type FocusStop } from '../helpers/focusTrail'

test.use({ storageState: { cookies: [], origins: [] } })
test.setTimeout(120_000)

const ADMIN_EMAIL = 'e2e-admin@e2e.example.com'

// Close, Admin, Active, Owner, 9 edit capabilities, 13 view capabilities,
// Cancel, Save. 28 controls. No date parts. maxSteps = 28 + 1 = 29.
// Close is recorded twice, so repeatLimit is 3.
const FORM_TAB_STEPS = 29
const REPEAT_LIMIT = 3

const CAPABILITIES = [
  'Catalog',
  'Inventory',
  'Orders',
  'Refunds & stored value',
  'Customers',
  'Marketing',
  'Content',
  'Settings',
  'Staff',
  'Catalog (view)',
  'Inventory (view)',
  'Orders (view)',
  'Customers (view)',
  'Companies (view)',
  'Marketing (view)',
  'Content (view)',
  'Settings (view)',
  'Shipping (view)',
  'Tax (view)',
  'Staff (view)',
  'Dashboard & reports',
  'Audit log',
] as const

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
  return page.evaluate((email) => {
    const dialog = [...document.querySelectorAll<HTMLElement>('[role="dialog"]')]
      .find(el => (el.textContent ?? '').includes(email))
    const active = document.activeElement
    return !!dialog && !!active && dialog.contains(active)
  }, ADMIN_EMAIL)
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

test.describe('Staff role dialog focus order', () => {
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

  test('opening the dialog moves focus inside, tabs the form in order, and Cancel restores Edit role @smoke', async ({ page }) => {
    await asAdmin(page)
    await page.goto('/admin/staff')
    const row = page.getByRole('row').filter({ hasText: ADMIN_EMAIL })
    const opener = row.getByRole('button', { name: 'Edit role', exact: true })
    await expect(opener).toBeVisible({ timeout: 60_000 })
    await page.waitForLoadState('networkidle', { timeout: 15_000 }).catch(() => {})

    const dialog = page.getByRole('dialog').filter({ hasText: ADMIN_EMAIL })
    await expect(async () => {
      await opener.click({ timeout: 5_000 })
      await expect(dialog).toBeVisible({ timeout: 2_000 })
    }).toPass({ timeout: 30_000 })

    const roleTrigger = dialog.getByRole('combobox')
    const activeSwitch = dialog.getByRole('switch', { name: 'Active', exact: true })
    const ownerSwitch = dialog.getByRole('switch', { name: 'Owner', exact: true })
    await expect(dialog.getByText(ADMIN_EMAIL, { exact: true })).toBeVisible({ timeout: 15_000 })
    await expect(roleTrigger).toBeVisible({ timeout: 15_000 })
    await expect(roleTrigger).toContainText('Admin', { timeout: 5_000 })
    await expect(dialog.getByRole('combobox')).toHaveCount(1, { timeout: 5_000 })
    await expect(activeSwitch).toBeEnabled({ timeout: 5_000 })
    await expect(activeSwitch).toBeChecked({ timeout: 5_000 })
    await expect(ownerSwitch).toBeEnabled({ timeout: 5_000 })
    await expect(ownerSwitch).toBeChecked({ timeout: 5_000 })
    for (const name of CAPABILITIES) {
      const box = dialog.getByRole('checkbox', { name, exact: true })
      await expect(box).toBeVisible({ timeout: 5_000 })
      await expect(box).toBeChecked({ timeout: 5_000 })
      // aria-disabled keeps the stop. Playwright treats that as not enabled.
      await expect(box).not.toHaveAttribute('disabled', { timeout: 5_000 })
      await expect(box).toHaveAttribute('aria-disabled', 'true', { timeout: 5_000 })
    }

    await expect.poll(() => focusInsideDialog(page), {
      timeout: 15_000,
      message: 'opening Edit role should move focus into the dialog',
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
    const check = (name: string) => (stop: FocusStop) => stop.role === 'checkbox' && stop.name === name
    const role = (stop: FocusStop) => stop.role === 'button' && stop.name === 'Admin'
    const active = (stop: FocusStop) => stop.role === 'button' && stop.name === 'Active'
    const owner = (stop: FocusStop) => stop.role === 'button' && stop.name === 'Owner'

    const expected: ExpectedStop[] = [
      { label: 'Close', ok: button('Close') },
      { label: 'Role', ok: role },
      { label: 'Active', ok: active },
      { label: 'Owner', ok: owner },
      ...CAPABILITIES.map(name => ({ label: name, ok: check(name) })),
      { label: 'Cancel', ok: button('Cancel') },
      { label: 'Save', ok: button('Save') },
    ]

    await trailFrom(page, () => dialog.getByRole('button', { name: 'Close', exact: true }).focus(), (trail) => {
      const cycle = cycleFrom(collapseConsecutive(trail), button('Close'))
      expectCycle(cycle, expected)

      for (const hidden of [
        'Inactive users cannot log in.',
        'Owners have every permission and can manage staff.',
        'Owners have every permission.',
        'Choose which areas this staff member can change.',
        'Can edit',
        'Can view',
        'Role',
        'Customer',
        'Search',
        'Edit role',
      ]) {
        expect(
          cycle.filter(stop => stop.name === hidden),
          `${hidden} is not part of the visible tab order: ${JSON.stringify(cycle)}`,
        ).toEqual([])
      }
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
