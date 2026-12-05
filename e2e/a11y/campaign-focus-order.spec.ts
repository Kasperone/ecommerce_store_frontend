// WCAG 2.4.3 Focus Order — the new-campaign dialog opened from
// /admin/campaigns. This is the create dialog (openCreate sets the edited
// row to null). It is not the payment-term dialog, the price-list dialog,
// the product page, the product-category dialog, or the tax-category dialog.
// Checkout, login, password recovery, personal sign-up, account profile,
// account security, the add-address dialog, the new-category dialog, the
// new-collection dialog, the new-product page, the product edit page, the
// variants section, the new-warehouse dialog, the new-tax-category dialog,
// the new-price-list dialog, and the new-payment-term dialog already have
// their own specs. Axe cannot verify tab order; this spec is the guardrail
// (see e2e/a11y/sweep.ts). The edit dialog (openEdit), the list table, the
// name buttons, Edit, Delete, Send, the filters, pagination,
// AdminCampaignDeleteConfirm, and the send confirm stay out of this cycle.
// The other admin routes stay uncovered.
import { expect, test, type Page } from '@playwright/test'
import { ApiClient } from '../fixtures/apiClient'
import { KNOWN_ADMIN } from '../fixtures/testUser'
import { collectFocusTrail, indexOfFocusStop, type FocusStop } from '../helpers/focusTrail'

test.use({ storageState: { cookies: [], origins: [] } })
test.setTimeout(120_000)

const DIALOG_TITLE = 'New campaign'

// Close, Name, Subject, Audience, Status, Body, Cancel, Save.
// Tab wraps on this trap, and collectFocusTrail throws when one stop
// repeats 6 times. This dialog has 8 stops, so nine steps is one cycle
// from Close through Save and the repeated Close. There is no switch and
// no number field on the create state.
const FORM_TAB_STEPS = 9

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

test.describe('New-campaign dialog focus order', () => {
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

  test('opening the dialog moves focus inside, tabs the form in order, and Cancel restores New campaign @smoke', async ({ page }) => {
    await asAdmin(page)
    await page.goto('/admin/campaigns')
    // 60s: the first hit on this admin route pays the Vite compile. The
    // list query and the dialog are client-gated, so a heading of
    // "Campaigns" is not ready.
    const opener = page.getByRole('button', { name: 'New campaign', exact: true })
    await expect(opener).toBeVisible({ timeout: 60_000 })
    await page.waitForLoadState('networkidle', { timeout: 15_000 }).catch(() => {})

    // The opener and the dialog share the accessible name "New campaign".
    // They are still separate locators.
    const dialog = page.getByRole('dialog', { name: DIALOG_TITLE })
    await expect(async () => {
      await opener.click({ timeout: 5_000 })
      await expect(dialog).toBeVisible({ timeout: 2_000 })
    }).toPass({ timeout: 30_000 })

    // Playwright's accessible name includes the required asterisk. The field
    // is the ready signal before the trail. Create defaults: audience all,
    // status draft. Segment, Scheduled at, and Sent at are not in the DOM.
    const nameField = dialog.getByRole('textbox', { name: 'Name*', exact: true })
    const subjectField = dialog.getByRole('textbox', { name: 'Subject*', exact: true })
    const audienceTrigger = dialog.getByRole('combobox').filter({ hasText: 'Everyone' })
    const statusTrigger = dialog.getByRole('combobox').filter({ hasText: 'Draft' })
    const bodyField = dialog.getByRole('textbox', { name: 'Body', exact: true })
    await expect(nameField).toBeVisible({ timeout: 15_000 })
    await expect(nameField).toBeEnabled({ timeout: 5_000 })
    await expect(nameField).toHaveValue('', { timeout: 5_000 })
    await expect(subjectField).toBeVisible({ timeout: 5_000 })
    await expect(subjectField).toHaveValue('', { timeout: 5_000 })
    await expect(audienceTrigger).toBeVisible({ timeout: 5_000 })
    await expect(statusTrigger).toBeVisible({ timeout: 5_000 })
    await expect(dialog.getByRole('combobox')).toHaveCount(2, { timeout: 5_000 })
    await expect(bodyField).toBeVisible({ timeout: 5_000 })
    await expect(bodyField).toHaveValue('', { timeout: 5_000 })

    await expect.poll(() => focusInsideDialog(page), {
      timeout: 15_000,
      message: 'opening New campaign should move focus into the dialog',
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
    // focusTrail reads the <label> text. The required asterisk is CSS
    // generated content, so the trail's names are "Name" and "Subject".
    // Each USelect trigger is a <button role="combobox"> with no aria-label.
    // focusTrail reports a <button> as "button", so the stop names are the
    // selected options "Everyone" and "Draft", not the field labels. The
    // closed options are not stops. Reka's bubble <select> is aria-hidden
    // and tabindex -1.
    const audience = (stop: FocusStop) => stop.role === 'button' && stop.name === 'Everyone'
    const status = (stop: FocusStop) => stop.role === 'button' && stop.name === 'Draft'
    // Body is a UTextarea with no placeholder. focusTrail does not read a
    // label off a <textarea>, so the stop name is empty. The hint is not
    // the stop name.
    const body = (stop: FocusStop, index: number) =>
      index === 5 && stop.role === 'textarea' && stop.name === ''

    // Template order for the create dialog (audience all, status draft).
    // Segment, Scheduled at, and Sent at are v-if and are not in the DOM.
    // The dialog chrome's Close control is first. The hidden submit button
    // (tabindex -1) is not a stop. Footer is Cancel, then Save.
    const expected: ExpectedStop[] = [
      { label: 'Close', ok: button('Close') },
      { label: 'Name', ok: text('Name') },
      { label: 'Subject', ok: text('Subject') },
      { label: 'Audience', ok: audience },
      { label: 'Status', ok: status },
      { label: 'Body', ok: body },
      { label: 'Cancel', ok: button('Cancel') },
      { label: 'Save', ok: button('Save') },
    ]

    await trailFrom(page, () => dialog.getByRole('button', { name: 'Close', exact: true }).focus(), (trail) => {
      const cycle = cycleFrom(trail, button('Close'))
      expectCycle(cycle, expected)

      for (const hidden of [
        'Internal name, shown in this list.',
        'The email subject line recipients see.',
        'Optional email body content.',
        'Customers',
        'Business (B2B)',
        'Segment',
        'Scheduled',
        'Sent',
        'Audience',
        'Status',
        'Scheduled at',
        'Sent at',
        'Edit',
        'Delete',
        'Send',
        'Search',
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
