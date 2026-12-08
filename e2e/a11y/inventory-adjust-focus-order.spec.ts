// WCAG 2.4.3 Focus Order — the adjust-stock dialog opened from an existing
// row on /admin/inventory. The list, filters, and the other row actions
// stay out of this cycle. Axe cannot verify tab order; this spec is the
// guardrail (see e2e/a11y/sweep.ts). Do not submit or change a value.
import { expect, test, type Locator, type Page } from '@playwright/test'
import { ApiClient } from '../fixtures/apiClient'
import { KNOWN_ADMIN } from '../fixtures/testUser'
import { collectFocusTrail, indexOfFocusStop, type FocusStop } from '../helpers/focusTrail'

test.use({ storageState: { cookies: [], origins: [] } })
test.setTimeout(120_000)

const DIALOG_TITLE = 'Adjust stock — '

// 11 controls, no date parts. maxSteps = 11 + 1 = 12. Increment and Close
// are each recorded twice, so repeatLimit is 3.
const FORM_TAB_STEPS = 12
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

test.describe('Adjust-stock dialog focus order', () => {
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

  test('opening the dialog moves focus inside, tabs the form in order, and Cancel restores Adjust @smoke', async ({ page }) => {
    await asAdmin(page)
    await page.goto('/admin/inventory')
    const opener = page.getByRole('button', { name: 'Adjust', exact: true }).first()
    await expect(opener).toBeVisible({ timeout: 60_000 })
    const row = page.getByRole('row').filter({ has: opener })
    const thresholdCell = (await row.getByRole('cell').nth(3).innerText({ timeout: 5_000 })).trim()
    await page.waitForLoadState('networkidle', { timeout: 15_000 }).catch(() => {})

    const dialog = page.getByRole('dialog', { name: /^Adjust stock — / })
    await expect(async () => {
      await opener.click({ timeout: 5_000 })
      await expect(dialog).toBeVisible({ timeout: 2_000 })
    }).toPass({ timeout: 30_000 })

    const warehouse = dialog.getByRole('combobox')
    const newStock = dialog.getByRole('spinbutton', { name: 'New stock*', exact: true })
    const threshold = dialog.getByRole('spinbutton', { name: 'Low-stock threshold', exact: true })
    const note = dialog.getByRole('textbox', { name: 'Note', exact: true })
    const close = dialog.getByRole('button', { name: 'Close', exact: true })
    await expect(warehouse).toBeVisible({ timeout: 15_000 })
    await expect(warehouse).toContainText('—', { timeout: 15_000 })
    await expect(dialog.getByRole('combobox')).toHaveCount(1, { timeout: 5_000 })
    const warehouseName = await trailNameOf(warehouse)
    expect(warehouseName).toContain('—')
    expect(warehouseName).not.toBe('Warehouse')
    const stockLine = dialog.getByText('Current stock:', { exact: false })
    await expect(stockLine).toBeVisible({ timeout: 5_000 })
    await expect.poll(async () => {
      const shown = Number((await stockLine.locator('span').innerText()).trim())
      const typed = Number((await newStock.inputValue()).replace(/,/g, ''))
      return !Number.isNaN(shown) && shown === typed
    }, { timeout: 5_000 }).toBe(true)
    await expect(threshold).toBeVisible({ timeout: 5_000 })
    await expect.poll(async () => (await threshold.inputValue()).replace(/,/g, ''), {
      timeout: 5_000,
    }).toBe(thresholdCell === '—' ? '' : String(Number(thresholdCell.replace(/,/g, ''))))
    await expect(note).toHaveValue('', { timeout: 5_000 })

    const newStockValue = Number((await newStock.inputValue()).replace(/,/g, ''))
    const thresholdRaw = (await threshold.inputValue()).replace(/,/g, '')
    const thresholdAtFloor = thresholdRaw !== '' && Number(thresholdRaw) <= 0
    const newStockDecrement = dialog.getByRole('button', { name: 'Decrement', exact: true }).nth(0)
    const thresholdDecrement = dialog.getByRole('button', { name: 'Decrement', exact: true }).nth(1)
    await expect(newStockDecrement).toHaveAttribute('aria-disabled', newStockValue <= 0 ? 'true' : 'false', { timeout: 5_000 })
    await expect(thresholdDecrement).toHaveAttribute('aria-disabled', thresholdAtFloor ? 'true' : 'false', { timeout: 5_000 })

    await expect.poll(() => focusInsideDialog(page), {
      timeout: 15_000,
      message: 'opening Adjust stock should move focus into the dialog',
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
    const warehouseStop = (stop: FocusStop) => stop.role === 'button' && stop.name === warehouseName

    const expected: ExpectedStop[] = [
      { label: 'Close', ok: button('Close') },
      { label: 'Warehouse', ok: warehouseStop },
      { label: 'New stock', ok: text('New stock') },
      { label: 'New stock increment', ok: stepper('Increment', 3) },
      { label: 'New stock decrement', ok: stepper('Decrement', 4) },
      { label: 'Low-stock threshold', ok: text('Low-stock threshold') },
      { label: 'Threshold increment', ok: stepper('Increment', 6) },
      { label: 'Threshold decrement', ok: stepper('Decrement', 7) },
      { label: 'Note', ok: text('Note') },
      { label: 'Cancel', ok: button('Cancel') },
      { label: 'Save', ok: button('Save') },
    ]

    await trailFrom(page, () => close.focus(), (trail) => {
      const cycle = cycleFrom(collapseConsecutive(trail), button('Close'))
      expectCycle(cycle, expected)
      for (const hidden of [
        'Warehouse',
        'No threshold',
        'Reason for the adjustment (optional)',
        'Select destination',
        'Show popup',
      ]) {
        expect(cycle.filter(stop => stop.name === hidden), `${hidden} is not a stop`).toEqual([])
      }
      expect(cycle.filter(stop => stop.role === 'combobox'), 'bubble select must stay out').toEqual([])
    })

    await dialog.getByRole('button', { name: 'Cancel', exact: true }).click()
    await expect(dialog).toBeHidden({ timeout: 5_000 })
    await expect(opener).toBeFocused({ timeout: 5_000 })
  })
})
