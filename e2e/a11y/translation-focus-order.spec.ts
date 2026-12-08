// WCAG 2.4.3 Focus Order — the translation editor opened from
// /admin/translations. The page boots on Shipping methods. This spec
// selects the Products tab and edits the first existing product. It does
// not create a row, change the language or status selects, or search.
// Axe cannot verify tab order; this spec is the guardrail (see
// e2e/a11y/sweep.ts). Do not submit.
import { expect, test, type Page } from '@playwright/test'
import { ApiClient } from '../fixtures/apiClient'
import { KNOWN_ADMIN } from '../fixtures/testUser'
import { collectFocusTrail, indexOfFocusStop, type FocusStop } from '../helpers/focusTrail'

test.use({ storageState: { cookies: [], origins: [] } })
test.setTimeout(120_000)

const DIALOG_TITLE = 'Edit translation'

// Close, Name, Description, Meta title, Meta description, Cancel, Save.
// 7 controls. No date parts. maxSteps = 7 + 1 = 8. Close is recorded
// twice, so repeatLimit is 3.
const FORM_TAB_STEPS = 8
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

test.describe('Translation editor focus order', () => {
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

  test('opening the dialog moves focus inside, tabs the form in order, and Cancel restores Edit @smoke', async ({ page }) => {
    await asAdmin(page)
    await page.goto('/admin/translations')
    const productsTab = page.getByRole('tab', { name: /^Products/ })
    await expect(productsTab).toBeVisible({ timeout: 60_000 })
    await expect(async () => {
      await productsTab.click({ timeout: 5_000 })
      await expect(productsTab).toHaveAttribute('aria-selected', 'true', { timeout: 2_000 })
    }).toPass({ timeout: 30_000 })

    const row = page.getByRole('row').filter({
      has: page.getByRole('button', { name: 'Edit', exact: true }),
    }).first()
    const opener = row.getByRole('button', { name: 'Edit', exact: true })
    await expect(opener).toBeVisible({ timeout: 60_000 })
    const productName = (await row.getByRole('cell').first().innerText()).trim()
    await page.waitForLoadState('networkidle', { timeout: 15_000 }).catch(() => {})

    const dialog = page.getByRole('dialog', { name: DIALOG_TITLE })
    await expect(async () => {
      await opener.click({ timeout: 5_000 })
      await expect(dialog).toBeVisible({ timeout: 2_000 })
    }).toPass({ timeout: 30_000 })

    const nameField = dialog.getByRole('textbox', { name: 'Name', exact: true })
    const descriptionField = dialog.getByRole('textbox', { name: 'Description', exact: true })
    const metaTitleField = dialog.getByRole('textbox', { name: 'Meta title', exact: true })
    const metaDescriptionField = dialog.getByRole('textbox', { name: 'Meta description', exact: true })
    await expect(nameField).toBeVisible({ timeout: 15_000 })
    await expect(nameField).toBeEnabled({ timeout: 5_000 })
    await expect(descriptionField).toBeVisible({ timeout: 5_000 })
    await expect(descriptionField).toBeEnabled({ timeout: 5_000 })
    await expect(metaTitleField).toBeVisible({ timeout: 5_000 })
    await expect(metaTitleField).toBeEnabled({ timeout: 5_000 })
    await expect(metaDescriptionField).toBeVisible({ timeout: 5_000 })
    await expect(metaDescriptionField).toBeEnabled({ timeout: 5_000 })
    await expect(dialog.getByRole('heading', { name: DIALOG_TITLE, exact: true })).toBeVisible({ timeout: 5_000 })
    await expect(dialog.getByText(productName, { exact: true }).first()).toBeVisible({ timeout: 5_000 })

    await expect.poll(() => focusInsideDialog(page), {
      timeout: 15_000,
      message: 'opening Edit translation should move focus into the dialog',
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
    const area = (name: string) => (stop: FocusStop) => stop.role === 'textarea' && stop.name === name

    const expected: ExpectedStop[] = [
      { label: 'Close', ok: button('Close') },
      { label: 'Name', ok: text('Name') },
      { label: 'Description', ok: area('Description') },
      { label: 'Meta title', ok: text('Meta title') },
      { label: 'Meta description', ok: area('Meta description') },
      { label: 'Cancel', ok: button('Cancel') },
      { label: 'Save', ok: button('Save') },
    ]

    await trailFrom(page, () => dialog.getByRole('button', { name: 'Close', exact: true }).focus(), (trail) => {
      const cycle = cycleFrom(collapseConsecutive(trail), button('Close'))
      expectCycle(cycle, expected)

      for (const hidden of [
        'Source (English)',
        'No source value',
        'Source changed',
        'Search by name…',
        'Polish',
        'All',
        'Edit',
      ]) {
        expect(
          cycle.filter(stop => stop.name === hidden),
          `${hidden} is not part of the visible tab order: ${JSON.stringify(cycle)}`,
        ).toEqual([])
      }
      expect(
        cycle.filter(stop => stop.name === ''),
        `an unlabeled field must stay out of the trail: ${JSON.stringify(cycle)}`,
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
