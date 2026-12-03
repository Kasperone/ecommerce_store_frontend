// WCAG 2.4.3 Focus Order — the new-collection dialog. Checkout is covered by
// checkout-focus-order.spec.ts; login, password recovery, personal sign-up,
// account profile, and account security by auth-focus-order.spec.ts; the
// add-address dialog by address-focus-order.spec.ts; the new-category dialog
// by category-focus-order.spec.ts. Axe cannot verify tab order; this spec is
// the guardrail (see e2e/a11y/sweep.ts).
import { expect, test, type Page } from '@playwright/test'
import { ApiClient } from '../fixtures/apiClient'
import { KNOWN_ADMIN } from '../fixtures/testUser'
import { collectFocusTrail, indexOfFocusStop, type FocusStop } from '../helpers/focusTrail'

test.use({ storageState: { cookies: [], origins: [] } })
test.setTimeout(120_000)

const DIALOG_TITLE = 'New collection'

// Close, both locale tabs, the English pane, Active, Sort order, the collapsed
// SEO summary, the hero drop zone and its file input, then Cancel and Save.
// Tab wraps on this short trap, and collectFocusTrail reports a repeated stop
// as a trap (in nuxt dev a longer walk can also enter the devtools frame).
// Twenty steps still includes Save.
const FORM_TAB_STEPS = 20

type ExpectedStop = {
  label: string
  ok: (stop: FocusStop) => boolean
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
    validate(await collectFocusTrail(page, { maxSteps: FORM_TAB_STEPS }))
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

test.describe('New-collection dialog focus order', () => {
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

  test('opening the dialog moves focus inside, tabs the form in order, and Cancel restores New collection @smoke', async ({ page }) => {
    await asAdmin(page)
    await page.goto('/admin/collections')
    // 60s: the heading is in the SSR shell, but the first hit on this admin
    // route pays the Vite compile. The collection query and the dialog are
    // client-gated, so the heading alone is not "ready".
    await expect(page.getByRole('heading', { name: 'Collections', exact: true }))
      .toBeVisible({ timeout: 60_000 })
    await page.waitForLoadState('networkidle', { timeout: 15_000 }).catch(() => {})

    const newCollection = page.getByRole('button', { name: 'New collection', exact: true })
    const dialog = page.getByRole('dialog', { name: DIALOG_TITLE })
    await expect(async () => {
      await newCollection.click({ timeout: 5_000 })
      await expect(dialog).toBeVisible({ timeout: 2_000 })
    }).toPass({ timeout: 30_000 })
    await expect(dialog.locator('[data-locale-pane="en"]').getByPlaceholder('Summer sale', { exact: true }))
      .toBeVisible({ timeout: 15_000 })

    await expect.poll(() => focusInsideDialog(page), {
      timeout: 15_000,
      message: 'opening New collection should move focus into the dialog',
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
    // UCheckbox is a <button role="checkbox">, which focusTrail reports as
    // "button". A native checkbox would be "checkbox".
    const active = (stop: FocusStop) =>
      (stop.role === 'checkbox' || stop.role === 'button') && stop.name === 'Active'
    // focusTrail reads aria-label, then an <input>'s label, and never a
    // textarea's label, so Description's stop name is empty. The placeholder
    // must not become that name.
    const description = (stop: FocusStop) => stop.role === 'textarea' && stop.name === ''
    // UInputNumber's spinbutton is an <input type="text" role="spinbutton">.
    // focusTrail reports that as a textbox; the name is the field label.
    const sortOrder = (stop: FocusStop) => stop.role === 'textbox' && stop.name === 'Sort order'

    // Template order for a new collection, English pane showing, SEO collapsed,
    // no hero file yet. Membership is edit-only. The dialog chrome's Close
    // control is before the tabs. The inactive Polish pane (v-show) and the
    // hidden submit button are not stops. Footer is Cancel, then Save.
    const expected: ExpectedStop[] = [
      { label: 'Close', ok: button('Close') },
      { label: 'English', ok: button('English') },
      { label: 'Polski', ok: button('Polski') },
      { label: 'Name', ok: text('Name') },
      { label: 'Slug', ok: text('Slug') },
      { label: 'Description', ok: description },
      { label: 'Active', ok: active },
      { label: 'Sort order', ok: sortOrder },
      { label: 'SEO meta', ok: stop => stop.role === 'summary' && stop.name === 'SEO meta' },
      { label: 'Hero drop zone', ok: button('Drop image or click to upload') },
      { label: 'Hero file input', ok: text('Drop image or click to upload') },
      { label: 'Cancel', ok: button('Cancel') },
      { label: 'Save', ok: button('Save') },
    ]

    await trailFrom(page, () => dialog.getByRole('button', { name: 'Close', exact: true }).focus(), (trail) => {
      const cycle = cycleFrom(trail, button('Close'))
      expectCycle(cycle, expected)

      for (const hidden of [
        'Wyprzedaż letnia',
        'wyprzedaz-letnia',
        'Opcjonalny opis',
        'Optional summary',
        'Summer sale',
        'summer-sale',
        'Meta title',
        'Meta description',
        'Alt text',
        'e.g. Summer collection banner',
        'Search products to add…',
        'Move up',
        'Move down',
        'Remove product',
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
    })

    await expect.poll(() => focusInsideDialog(page), {
      timeout: 5_000,
      message: 'focus should still be inside the dialog after tabbing the form',
    }).toBe(true)

    await dialog.getByRole('button', { name: 'Cancel', exact: true }).click()
    await expect(dialog).toBeHidden({ timeout: 5_000 })
    await expect(newCollection).toBeFocused({ timeout: 5_000 })
  })
})
