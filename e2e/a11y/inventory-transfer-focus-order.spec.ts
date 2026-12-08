// WCAG 2.4.3 Focus Order — the transfer dialog opened from an existing row
// on /admin/inventory. One warehouse is seeded: From shows it, To stays on
// "Select destination". Quantity starts at 1. Do not submit.
import { expect, test, type Locator, type Page } from '@playwright/test'
import { ApiClient } from '../fixtures/apiClient'
import { KNOWN_ADMIN } from '../fixtures/testUser'
import { collectFocusTrail, indexOfFocusStop, type FocusStop } from '../helpers/focusTrail'

test.use({ storageState: { cookies: [], origins: [] } })
test.setTimeout(120_000)

const DIALOG_TITLE = 'Transfer stock — '

// 9 controls. maxSteps = 9 + 1 = 10. Close is recorded twice, so
// repeatLimit is 3.
const FORM_TAB_STEPS = 10
const REPEAT_LIMIT = 3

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

async function trailNameOf(locator: Locator): Promise<string> {
  return locator.evaluate(el => (el.textContent ?? '').replace(/\s+/g, ' ').trim().slice(0, 120))
}

test.describe('Transfer-stock dialog focus order', () => {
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

  test('opening the dialog moves focus inside, tabs the form in order, and Cancel restores Transfer @smoke', async ({ page }) => {
    await asAdmin(page)
    await page.goto('/admin/inventory')
    const opener = page.getByRole('table').getByRole('button', { name: 'Transfer', exact: true }).first()
    await expect(opener).toBeVisible({ timeout: 60_000 })
    await page.waitForLoadState('networkidle', { timeout: 15_000 }).catch(() => {})

    const dialog = page.getByRole('dialog', { name: /^Transfer stock — / })
    await expect(async () => {
      await opener.click({ timeout: 5_000 })
      await expect(dialog).toBeVisible({ timeout: 2_000 })
    }).toPass({ timeout: 30_000 })

    const fromWarehouse = dialog.getByRole('combobox').nth(0)
    const toWarehouse = dialog.getByRole('combobox').nth(1)
    const quantity = dialog.getByRole('spinbutton', { name: 'Quantity*', exact: true })
    const note = dialog.getByRole('textbox', { name: 'Note', exact: true })
    const close = dialog.getByRole('button', { name: 'Close', exact: true })
    const decrement = dialog.getByRole('button', { name: 'Decrement', exact: true })
    await expect(fromWarehouse).toBeVisible({ timeout: 15_000 })
    await expect(dialog.getByRole('combobox')).toHaveCount(2, { timeout: 5_000 })
    const fromName = await trailNameOf(fromWarehouse)
    const toName = await trailNameOf(toWarehouse)
    expect(fromName).toContain('—')
    expect(toName).toBe('Select destination')
    await expect(quantity).toHaveValue('1', { timeout: 5_000 })
    await expect(decrement).toHaveAttribute('aria-disabled', 'true', { timeout: 5_000 })
    await expect(note).toHaveValue('', { timeout: 5_000 })
    await expect(dialog.getByRole('button', { name: 'Transfer', exact: true })).toBeEnabled({ timeout: 5_000 })

    await expect.poll(() => focusInsideDialog(page), {
      timeout: 15_000,
      message: 'opening Transfer stock should move focus into the dialog',
    }).toBe(true)
    await page.keyboard.press('Shift+Tab')
    expect(await focusInsideDialog(page), `Shift+Tab left the dialog (${await describeFocus(page)})`).toBe(true)
    for (let step = 0; step < FORM_TAB_STEPS; step++) {
      await page.keyboard.press('Tab')
      expect(await focusInsideDialog(page), `Tab ${step + 1} left the dialog (${await describeFocus(page)})`).toBe(true)
    }

    const button = (name: string) => (stop: FocusStop) => stop.role === 'button' && stop.name === name
    const text = (name: string) => (stop: FocusStop) => stop.role === 'textbox' && stop.name === name
    const stepper = (name: string, at: number) => (stop: FocusStop, index: number) =>
      index === at && stop.role === 'button' && stop.name === name
    const fromStop = (stop: FocusStop) => stop.role === 'button' && stop.name === fromName
    const toStop = (stop: FocusStop) => stop.role === 'button' && stop.name === 'Select destination'

    const expected: ExpectedStop[] = [
      { label: 'Close', ok: button('Close') },
      { label: 'From warehouse', ok: fromStop },
      { label: 'To warehouse', ok: toStop },
      { label: 'Quantity', ok: text('Quantity') },
      { label: 'Quantity increment', ok: stepper('Increment', 4) },
      { label: 'Quantity decrement', ok: stepper('Decrement', 5) },
      { label: 'Note', ok: text('Note') },
      { label: 'Cancel', ok: button('Cancel') },
      { label: 'Transfer', ok: button('Transfer') },
    ]

    await trailFrom(page, () => close.focus(), (trail) => {
      const cycle = cycleFrom(collapseConsecutive(trail), button('Close'))
      expectCycle(cycle, expected)
      for (const hidden of ['From warehouse', 'To warehouse', 'Show popup']) {
        expect(cycle.filter(stop => stop.name === hidden), `${hidden} is not a stop`).toEqual([])
      }
      expect(cycle.filter(stop => stop.role === 'combobox'), 'bubble select must stay out').toEqual([])
    })

    await dialog.getByRole('button', { name: 'Cancel', exact: true }).click()
    await expect(dialog).toBeHidden({ timeout: 5_000 })
    await expect(opener).toBeFocused({ timeout: 5_000 })
  })
})
