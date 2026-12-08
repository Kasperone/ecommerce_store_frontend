// WCAG 2.4.3 Focus Order — the new-page dialog opened from /admin/pages.
// Create defaults: empty slug, type Standard, language EN. The editor and
// the other CMS dialogs have their own specs. Do not press Create.
import { expect, test, type Page } from '@playwright/test'
import { ApiClient } from '../fixtures/apiClient'
import { KNOWN_ADMIN } from '../fixtures/testUser'
import { collectFocusTrail, indexOfFocusStop, type FocusStop } from '../helpers/focusTrail'

test.use({ storageState: { cookies: [], origins: [] } })
test.setTimeout(120_000)

const DIALOG_TITLE = 'New page'

// Close, Slug, Standard, EN, Cancel, Create. Six controls. One more step
// records Close again (7). Close is recorded twice, so repeatLimit is 3.
const FORM_TAB_STEPS = 7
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

test.describe('New-page dialog focus order', () => {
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

  test('opening the dialog moves focus inside, tabs the form in order, and Cancel restores New page @smoke', async ({ page }) => {
    await asAdmin(page)
    await page.goto('/admin/pages')
    const opener = page.getByRole('button', { name: 'New page', exact: true })
    await expect(opener).toBeVisible({ timeout: 60_000 })
    await page.waitForLoadState('networkidle', { timeout: 15_000 }).catch(() => {})

    const dialog = page.getByRole('dialog', { name: DIALOG_TITLE })
    await expect(async () => {
      await opener.click({ timeout: 5_000 })
      await expect(dialog).toBeVisible({ timeout: 2_000 })
    }).toPass({ timeout: 30_000 })

    const slugField = dialog.getByRole('textbox', { name: 'Slug*', exact: true })
    const typeTrigger = dialog.getByRole('combobox').nth(0)
    const localeTrigger = dialog.getByRole('combobox').nth(1)
    await expect(slugField).toBeVisible({ timeout: 15_000 })
    await expect(slugField).toHaveValue('', { timeout: 5_000 })
    await expect(dialog.getByRole('combobox')).toHaveCount(2, { timeout: 5_000 })
    await expect(typeTrigger).toContainText('Standard', { timeout: 5_000 })
    await expect(localeTrigger).toContainText('EN', { timeout: 5_000 })

    await expect.poll(() => focusInsideDialog(page), {
      timeout: 15_000,
      message: 'opening New page should move focus into the dialog',
    }).toBe(true)

    await page.keyboard.press('Shift+Tab')
    expect(await focusInsideDialog(page), `Shift+Tab left the dialog (${await describeFocus(page)})`).toBe(true)
    for (let step = 0; step < FORM_TAB_STEPS; step++) {
      await page.keyboard.press('Tab')
      expect(await focusInsideDialog(page), `Tab ${step + 1} left the dialog (${await describeFocus(page)})`).toBe(true)
    }

    const button = (name: string) => (stop: FocusStop) => stop.role === 'button' && stop.name === name
    const text = (name: string) => (stop: FocusStop) => stop.role === 'textbox' && stop.name === name
    const expected: ExpectedStop[] = [
      { label: 'Close', ok: button('Close') },
      { label: 'Slug', ok: text('Slug') },
      { label: 'Type', ok: button('Standard') },
      { label: 'Language', ok: button('EN') },
      { label: 'Cancel', ok: button('Cancel') },
      { label: 'Create', ok: button('Create') },
    ]

    await trailFrom(page, () => dialog.getByRole('button', { name: 'Close', exact: true }).focus(), (trail) => {
      const cycle = cycleFrom(collapseConsecutive(trail), button('Close'))
      expectCycle(cycle, expected)
      for (const hidden of ['about-us', 'Home', 'Landing', 'PL', 'Type', 'Language']) {
        expect(cycle.filter(stop => stop.name === hidden), `${hidden} is not a stop`).toEqual([])
      }
      expect(cycle.filter(stop => stop.role === 'combobox'), 'bubble select must stay out').toEqual([])
    })

    await dialog.getByRole('button', { name: 'Cancel', exact: true }).click()
    await expect(dialog).toBeHidden({ timeout: 5_000 })
    await expect(opener).toBeFocused({ timeout: 5_000 })
  })
})
