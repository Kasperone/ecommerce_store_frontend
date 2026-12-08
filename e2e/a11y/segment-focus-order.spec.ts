// WCAG 2.4.3 Focus Order — the new-segment dialog opened from /admin/segments.
// This is the create dialog (openCreate sets the edited row to null). Checkout,
// login, password recovery, personal sign-up, account profile, account
// security, the add-address dialog, the new-category dialog, the
// new-collection dialog, the new-product page, the product edit page, the
// variants section, the new-warehouse dialog, the new-tax-category dialog,
// the new-price-list dialog, the new-payment-term dialog, the new-coupon
// dialog, the new-banner dialog, and the new-campaign dialog already have
// their own specs. Axe cannot verify tab order; this spec is the guardrail
// (see e2e/a11y/sweep.ts). The edit dialog, the list table, the name buttons,
// Edit, Delete, the filters, pagination, and the live "Matches N customers"
// panel stay out of this cycle. The other admin routes stay uncovered.
import { expect, test, type Page } from '@playwright/test'
import { ApiClient } from '../fixtures/apiClient'
import { KNOWN_ADMIN } from '../fixtures/testUser'
import { collectFocusTrail, indexOfFocusStop, type FocusStop } from '../helpers/focusTrail'

test.use({ storageState: { cookies: [], origins: [] } })
test.setTimeout(120_000)

const DIALOG_TITLE = 'New segment'

// Close, Name, Description, Active, Tags, Tag match, Min orders, Increment,
// Decrement, Max orders, Increment, Decrement, Min total spent, Increment,
// Decrement, Currency, Last order after, Last order before, Country, Account
// type, Cancel, Save. That is 22 controls. Chromium tabs through each part
// of a type="date" input while focus stays on that input, and focusTrail
// records the input once per part (4). The raw walk is 22 + 3 extra
// recordings for each of the two date fields, and one more step lands on
// Close again (29). repeatLimit sits above those 4 recordings. Increment
// appears three times in the cycle, under that cap. The order assertion
// collapses consecutive recordings of the same date field back to one stop.
const FORM_TAB_STEPS = 29
const REPEAT_LIMIT = 5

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

// Date parts are the same focused input. Collapse only consecutive repeats
// so Increment, which recurs later in the cycle, stays a separate stop.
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

test.describe('New-segment dialog focus order', () => {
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

  test('opening the dialog moves focus inside, tabs the form in order, and Cancel restores New segment @smoke', async ({ page }) => {
    await asAdmin(page)
    await page.goto('/admin/segments')
    // 60s: the first hit on this admin route pays the Vite compile. The
    // list query and the dialog are client-gated, so a heading of
    // "Segments" is not ready.
    const opener = page.getByRole('button', { name: 'New segment', exact: true })
    await expect(opener).toBeVisible({ timeout: 60_000 })
    await page.waitForLoadState('networkidle', { timeout: 15_000 }).catch(() => {})

    // The opener and the dialog share the accessible name "New segment".
    // They are still separate locators.
    const dialog = page.getByRole('dialog', { name: DIALOG_TITLE })
    await expect(async () => {
      await opener.click({ timeout: 5_000 })
      await expect(dialog).toBeVisible({ timeout: 2_000 })
    }).toPass({ timeout: 30_000 })

    // Playwright's accessible name includes the required asterisk. The field
    // is the ready signal before the trail. Create defaults: active on, tag
    // match any, no tags, the three numbers null, currency unset, role any.
    const nameField = dialog.getByRole('textbox', { name: 'Name*', exact: true })
    const descriptionField = dialog.getByRole('textbox', { name: 'Description', exact: true })
    const countryField = dialog.getByRole('textbox', { name: 'Country', exact: true })
    const minOrders = dialog.getByRole('spinbutton', { name: 'Min orders', exact: true })
    const maxOrders = dialog.getByRole('spinbutton', { name: 'Max orders', exact: true })
    const minSpent = dialog.getByRole('spinbutton', { name: 'Min total spent', exact: true })
    const afterField = dialog.getByRole('textbox', { name: 'Last order after', exact: true })
    const beforeField = dialog.getByRole('textbox', { name: 'Last order before', exact: true })
    const tags = dialog.getByRole('button', { name: 'Select tags', exact: true })
    const tagMatch = dialog.getByRole('combobox').filter({ hasText: 'Any tag' })
    const currency = dialog.getByRole('combobox').filter({ hasText: 'Select currency' })
    const accountType = dialog.getByRole('combobox').filter({ hasText: /^Any$/ })
    const active = dialog.getByRole('checkbox', { name: 'Active', exact: true })
    await expect(nameField).toBeVisible({ timeout: 15_000 })
    await expect(nameField).toBeEnabled({ timeout: 5_000 })
    await expect(nameField).toHaveValue('', { timeout: 5_000 })
    await expect(descriptionField).toHaveValue('', { timeout: 5_000 })
    await expect(countryField).toHaveValue('', { timeout: 5_000 })
    await expect(minOrders).toBeVisible({ timeout: 5_000 })
    await expect(minOrders).toHaveValue('', { timeout: 5_000 })
    await expect(maxOrders).toHaveValue('', { timeout: 5_000 })
    await expect(minSpent).toHaveValue('', { timeout: 5_000 })
    await expect(afterField).toHaveValue('', { timeout: 5_000 })
    await expect(beforeField).toHaveValue('', { timeout: 5_000 })
    await expect(tags).toBeVisible({ timeout: 5_000 })
    await expect(tagMatch).toBeVisible({ timeout: 5_000 })
    await expect(currency).toBeVisible({ timeout: 5_000 })
    await expect(accountType).toBeVisible({ timeout: 5_000 })
    await expect(dialog.getByRole('combobox')).toHaveCount(3, { timeout: 5_000 })
    await expect(active).toBeEnabled({ timeout: 5_000 })
    await expect(active).toBeChecked({ timeout: 5_000 })

    await expect.poll(() => focusInsideDialog(page), {
      timeout: 15_000,
      message: 'opening New segment should move focus into the dialog',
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
    // Name-only matches Increment and Decrement three times each. Pin the index.
    const stepper = (name: string, at: number) => (stop: FocusStop, index: number) =>
      index === at && stop.role === 'button' && stop.name === name
    // focusTrail reads the <label> text. The required asterisk is CSS
    // generated content, so the trail's name is "Name".
    // Description is a UTextarea with no placeholder. focusTrail does not
    // read a label off a <textarea>, so the stop name is empty.
    const description = (stop: FocusStop, index: number) =>
      index === 2 && stop.role === 'textarea' && stop.name === ''
    // UCheckbox is a <button role="checkbox">. focusTrail reports a <button>
    // as "button" and reads the checkbox label. Active is checked on create.
    const activeStop = (stop: FocusStop) => stop.role === 'button' && stop.name === 'Active'
    // USelectMenu's closed trigger is named with its placeholder.
    const tagsStop = (stop: FocusStop) => stop.role === 'button' && stop.name === 'Select tags'
    // USelect triggers are <button role="combobox"> with no aria-label.
    // focusTrail reports "button" and the selected option or placeholder,
    // not the field label. Closed options are not stops. Currency has no
    // selection, so the trigger text is the placeholder.
    const tagMatchStop = (stop: FocusStop) => stop.role === 'button' && stop.name === 'Any tag'
    const currencyStop = (stop: FocusStop) => stop.role === 'button' && stop.name === 'Select currency'
    const accountTypeStop = (stop: FocusStop) => stop.role === 'button' && stop.name === 'Any'
    // The three UInputNumbers are null on create. The trail asserts the label.
    // type="date" still reports textbox. Each date collapses to one stop.

    const expected: ExpectedStop[] = [
      { label: 'Close', ok: button('Close') },
      { label: 'Name', ok: text('Name') },
      { label: 'Description', ok: description },
      { label: 'Active', ok: activeStop },
      { label: 'Tags', ok: tagsStop },
      { label: 'Tag match', ok: tagMatchStop },
      { label: 'Min orders', ok: text('Min orders') },
      { label: 'Min orders increment', ok: stepper('Increment', 7) },
      { label: 'Min orders decrement', ok: stepper('Decrement', 8) },
      { label: 'Max orders', ok: text('Max orders') },
      { label: 'Max orders increment', ok: stepper('Increment', 10) },
      { label: 'Max orders decrement', ok: stepper('Decrement', 11) },
      { label: 'Min total spent', ok: text('Min total spent') },
      { label: 'Min total spent increment', ok: stepper('Increment', 13) },
      { label: 'Min total spent decrement', ok: stepper('Decrement', 14) },
      { label: 'Currency', ok: currencyStop },
      { label: 'Last order after', ok: text('Last order after') },
      { label: 'Last order before', ok: text('Last order before') },
      { label: 'Country', ok: text('Country') },
      { label: 'Account type', ok: accountTypeStop },
      { label: 'Cancel', ok: button('Cancel') },
      { label: 'Save', ok: button('Save') },
    ]

    await trailFrom(page, () => dialog.getByRole('button', { name: 'Close', exact: true }).focus(), (trail) => {
      const cycle = cycleFrom(collapseConsecutive(trail), button('Close'))
      expectCycle(cycle, expected)

      for (const hidden of [
        'Internal name, shown in this list.',
        'Requires a currency.',
        'Two-letter or full country name.',
        'Membership filters',
        'All tags',
        'Customers',
        'Business (B2B)',
        'Currency',
        'Tags',
        'Show popup',
        'Search',
        'Edit',
        'Delete',
      ]) {
        expect(
          cycle.filter(stop => stop.name === hidden),
          `${hidden} is not part of the visible tab order: ${JSON.stringify(cycle)}`,
        ).toEqual([])
      }
      expect(
        cycle.filter(stop => stop.name.startsWith('Matches')),
        `the live preview is not a stop: ${JSON.stringify(cycle)}`,
      ).toEqual([])
      expect(
        cycle.filter(stop => stop.role === 'button' && stop.name === ''),
        `hidden submit must stay out of the trail: ${JSON.stringify(cycle)}`,
      ).toEqual([])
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
