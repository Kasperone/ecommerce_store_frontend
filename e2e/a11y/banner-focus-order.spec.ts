// WCAG 2.4.3 Focus Order — the new-banner dialog opened from /admin/banners.
// This is the create dialog (openCreate sets the edited row to null). It is
// not the payment-term dialog, the price-list dialog, the product page, the
// product-category dialog, or the tax-category dialog. Checkout, login,
// password recovery, personal sign-up, account profile, account security,
// the add-address dialog, the new-category dialog, the new-collection dialog,
// the new-product page, the product edit page, the variants section, the
// new-warehouse dialog, the new-tax-category dialog, the new-price-list
// dialog, and the new-payment-term dialog already have their own specs.
// Axe cannot verify tab order; this spec is the guardrail (see
// e2e/a11y/sweep.ts). The edit dialog (openEdit), the list table, the name
// buttons, Edit, Delete, the filters, pagination, and
// AdminBannerDeleteConfirm stay out of this cycle. The other admin routes
// stay uncovered.
import { expect, test, type Page } from '@playwright/test'
import { ApiClient } from '../fixtures/apiClient'
import { KNOWN_ADMIN } from '../fixtures/testUser'
import { collectFocusTrail, indexOfFocusStop, type FocusStop } from '../helpers/focusTrail'

test.use({ storageState: { cookies: [], origins: [] } })
test.setTimeout(120_000)

const DIALOG_TITLE = 'New banner'

// Close, Title, Subtitle, Upload image, the file input, Or paste a URL,
// Link URL, Placement, Sort order, Increment, Decrement, Starts at, Ends at,
// Active, Cancel, Save. That is 16 controls. Chromium tabs through each
// part of a datetime-local input while focus stays on that input, and
// focusTrail records the input once per part (7). The raw walk is 16 + 6
// extra recordings for each of the two datetime fields, and one more step
// lands on Close again (29). repeatLimit sits above those 7 recordings.
// The order assertion collapses consecutive recordings of the same datetime
// field back to one stop.
const FORM_TAB_STEPS = 29
const REPEAT_LIMIT = 8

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

// datetime-local parts are the same focused input. Collapse only consecutive
// repeats so a later stop with the same name would still count on its own.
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

test.describe('New-banner dialog focus order', () => {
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

  test('opening the dialog moves focus inside, tabs the form in order, and Cancel restores New banner @smoke', async ({ page }) => {
    await asAdmin(page)
    await page.goto('/admin/banners')
    // 60s: the first hit on this admin route pays the Vite compile. The
    // list query and the dialog are client-gated, so a heading of
    // "Banners" is not ready.
    const opener = page.getByRole('button', { name: 'New banner', exact: true })
    await expect(opener).toBeVisible({ timeout: 60_000 })
    await page.waitForLoadState('networkidle', { timeout: 15_000 }).catch(() => {})

    // The opener and the dialog share the accessible name "New banner".
    // They are still separate locators.
    const dialog = page.getByRole('dialog', { name: DIALOG_TITLE })
    await expect(async () => {
      await opener.click({ timeout: 5_000 })
      await expect(dialog).toBeVisible({ timeout: 2_000 })
    }).toPass({ timeout: 30_000 })

    // Playwright's accessible name includes the required asterisk. The field
    // is the ready signal before the trail. Create defaults: no image, home
    // hero, sort order 0, active on, no Remove control.
    const titleField = dialog.getByRole('textbox', { name: 'Title*', exact: true })
    const placementTrigger = dialog.getByRole('combobox')
    const sortOrder = dialog.getByRole('spinbutton', { name: 'Sort order', exact: true })
    const activeSwitch = dialog.getByRole('switch', { name: 'Active', exact: true })
    await expect(titleField).toBeVisible({ timeout: 15_000 })
    await expect(titleField).toBeEnabled({ timeout: 5_000 })
    await expect(titleField).toHaveValue('', { timeout: 5_000 })
    await expect(placementTrigger).toBeVisible({ timeout: 5_000 })
    await expect(placementTrigger).toContainText('Home hero', { timeout: 5_000 })
    await expect(dialog.getByRole('combobox')).toHaveCount(1, { timeout: 5_000 })
    await expect(sortOrder).toBeVisible({ timeout: 5_000 })
    await expect(sortOrder).toHaveValue('0', { timeout: 5_000 })
    await expect(activeSwitch).toBeEnabled({ timeout: 5_000 })
    await expect(activeSwitch).toBeChecked({ timeout: 5_000 })
    await expect(dialog.getByRole('button', { name: 'Remove', exact: true })).toHaveCount(0, { timeout: 5_000 })

    await expect.poll(() => focusInsideDialog(page), {
      timeout: 15_000,
      message: 'opening New banner should move focus into the dialog',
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
    const stepper = (name: string, at: number) => (stop: FocusStop, index: number) =>
      index === at && stop.role === 'button' && stop.name === name
    // focusTrail reads the <label> text. The required asterisk is CSS
    // generated content, so the trail's name is "Title".
    // Subtitle is a UTextarea with no placeholder. focusTrail does not read
    // a label off a <textarea>, so the stop name is empty.
    const subtitle = (stop: FocusStop, index: number) =>
      index === 2 && stop.role === 'textarea' && stop.name === ''
    // The drop zone is a <div role="button"> with aria-label "Upload image".
    // focusTrail reports that as role "button". The hint is not the name.
    const uploadZone = (stop: FocusStop) => stop.role === 'button' && stop.name === 'Upload image'
    // The file input is type="file" and has no tabindex -1, so it is its own
    // stop. focusTrail reports an <input> that is not a radio or checkbox as
    // "textbox". It follows the drop zone, the order Tab reaches.
    const fileInput = (stop: FocusStop) => stop.role === 'textbox' && stop.name === 'Upload image'
    // USelect's trigger is a <button role="combobox"> with no aria-label.
    // focusTrail reports a <button> as "button", so the stop name is the
    // selected option "Home hero", not "Placement". "Promo strip" is not a stop.
    const placement = (stop: FocusStop) => stop.role === 'button' && stop.name === 'Home hero'
    // Sort order is one UInputNumber. The input's trail name is the label.
    // On create the value is 0; that is asserted on the control, not the trail.
    // USwitch is a <button role="switch">. focusTrail reports a <button> as
    // "button" and reads aria-label. The switch is enabled and checked.
    const active = (stop: FocusStop) => stop.role === 'button' && stop.name === 'Active'

    // Template order for the create dialog (no image yet, placement
    // home_hero). There is no thumbnail and no Remove button. The dialog
    // chrome's Close control is first. The hidden submit button
    // (tabindex -1) is not a stop. Footer is Cancel, then Save.
    const expected: ExpectedStop[] = [
      { label: 'Close', ok: button('Close') },
      { label: 'Title', ok: text('Title') },
      { label: 'Subtitle', ok: subtitle },
      { label: 'Upload image', ok: uploadZone },
      { label: 'Upload image file', ok: fileInput },
      { label: 'Or paste a URL', ok: text('Or paste a URL') },
      { label: 'Link URL', ok: text('Link URL') },
      { label: 'Placement', ok: placement },
      { label: 'Sort order', ok: text('Sort order') },
      { label: 'Sort order increment', ok: stepper('Increment', 9) },
      { label: 'Sort order decrement', ok: stepper('Decrement', 10) },
      { label: 'Starts at', ok: text('Starts at') },
      { label: 'Ends at', ok: text('Ends at') },
      { label: 'Active', ok: active },
      { label: 'Cancel', ok: button('Cancel') },
      { label: 'Save', ok: button('Save') },
    ]

    await trailFrom(page, () => dialog.getByRole('button', { name: 'Close', exact: true }).focus(), (trail) => {
      const cycle = cycleFrom(collapseConsecutive(trail), button('Close'))
      expectCycle(cycle, expected)

      for (const hidden of [
        'Drag & drop or click — JPEG, PNG, WebP, up to 5 MB',
        'https://… image URL',
        'Optional. Where the banner links when clicked.',
        'Promo strip',
        'Lower numbers show first.',
        'Optional. End must be after start.',
        'Image URL',
        'Placement',
        'Remove',
        'Edit',
        'Delete',
      ]) {
        expect(
          cycle.filter(stop => stop.name === hidden),
          `${hidden} is not part of the visible tab order: ${JSON.stringify(cycle)}`,
        ).toEqual([])
      }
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
