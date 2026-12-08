// WCAG 2.4.3 Focus Order — the settings page (/admin/settings).
// This is a page in the admin layout, not a trapped dialog: Tab after Save
// enters the sidebar. The sequence stops on Save. The color popover is a
// portaled dialog with no focusable controls; leave it closed. The error
// alert is absent unless a save fails. Axe cannot verify tab order; this
// spec is the guardrail (see e2e/a11y/sweep.ts). Do not submit.
import { expect, test, type Page } from '@playwright/test'
import { ApiClient } from '../fixtures/apiClient'
import { KNOWN_ADMIN } from '../fixtures/testUser'
import { collectFocusTrail, indexOfFocusStop, type FocusStop } from '../helpers/focusTrail'

test.use({ storageState: { cookies: [], origins: [] } })
test.setTimeout(120_000)

// 25 controls that are not steppers (20 text inputs, the color swatch,
// 3 switches, Save) plus 7 number fields × (input, Increment, Decrement)
// = 21. 25 + 21 = 46. No datetime-local and no type=date, so nothing repeats
// consecutively and the collapsed sequence is still 46. collectFocusTrail
// records the start and then tabs, so 46 steps end on Save. The next Tab
// enters the sidebar and is not recorded. Increment is recorded 7 times.
// The helper throws when a key's count is >= repeatLimit, so 8 is the
// smallest limit that survives 7.
const FORM_TAB_STEPS = 46
const REPEAT_LIMIT = 8

type ExpectedStop = {
  label: string
  ok: (stop: FocusStop, index: number) => boolean
}

function sequenceFromStoreName(
  trail: FocusStop[],
  start: (stop: FocusStop) => boolean,
  end: (stop: FocusStop) => boolean,
): FocusStop[] {
  const first = trail.findIndex(start)
  if (first === -1) return trail
  const last = trail.findIndex((stop, index) => index >= first && end(stop))
  return last === -1 ? trail.slice(first) : trail.slice(first, last + 1)
}

// Collapse only consecutive repeats. Increment recurs later in the page and
// must stay a separate stop.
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
    validate(await collectFocusTrail(page, { maxSteps: FORM_TAB_STEPS, repeatLimit: REPEAT_LIMIT }))
  }).toPass({ timeout: 15_000 })
}

test.describe('Settings page focus order', () => {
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

  test('tabs the settings form in order from Store name through Save changes @smoke', async ({ page }) => {
    await asAdmin(page)
    await page.goto('/admin/settings')
    // 60s: the first hit on this admin route pays the Vite compile. The
    // store-config query is client-gated, and every control is disabled
    // until it resolves. The heading alone is not "ready".
    const main = page.getByRole('main')
    // Playwright's accessible name includes the required asterisk. focusTrail
    // reads the label's text, and the asterisk is CSS, so the trail name is
    // "Store name".
    const storeNameField = main.getByRole('textbox', { name: 'Store name*', exact: true })
    await expect(storeNameField).toBeVisible({ timeout: 60_000 })
    await expect(storeNameField).toBeEnabled({ timeout: 15_000 })
    await expect(storeNameField).toHaveValue('E-commerce Store', { timeout: 15_000 })
    await page.waitForLoadState('networkidle', { timeout: 15_000 }).catch(() => {})
    const saveButton = main.getByRole('button', { name: 'Save changes', exact: true })
    await expect(saveButton).toBeVisible({ timeout: 15_000 })
    await expect(saveButton).toBeEnabled({ timeout: 15_000 })
    await expect(main.getByRole('switch', { name: 'Send recovery emails', exact: true })).not.toBeChecked({ timeout: 5_000 })
    await expect(main.getByRole('switch', { name: 'Enable gift cards', exact: true })).not.toBeChecked({ timeout: 5_000 })
    await expect(main.getByRole('switch', { name: 'Enable store credit', exact: true })).not.toBeChecked({ timeout: 5_000 })

    const button = (name: string) => (stop: FocusStop) => stop.role === 'button' && stop.name === name
    const text = (name: string) => (stop: FocusStop) => stop.role === 'textbox' && stop.name === name
    // Name-only matches Increment and Decrement seven times each. Pin the index.
    const stepper = (name: string, at: number) => (stop: FocusStop, index: number) =>
      index === at && stop.role === 'button' && stop.name === name
    const storeName = text('Store name')
    const save = button('Save changes')

    // Template order inside <main>, loaded store-config, color popover closed,
    // alert absent. Each UInputNumber is the input, then Increment, then
    // Decrement, including at its min or max. FX rates follow CURRENCIES:
    // USD, PLN, EUR. Switches are buttons named by their field labels.
    // Admin chrome is outside <main>.
    const expected: ExpectedStop[] = [
      { label: 'Store name', ok: storeName },
      { label: 'Legal name', ok: text('Legal name') },
      { label: 'Contact email', ok: text('Contact email') },
      { label: 'Phone', ok: text('Phone') },
      { label: 'Tagline', ok: text('Tagline') },
      { label: 'Email sender name', ok: text('Email sender name') },
      { label: 'Primary brand color swatch', ok: button('Primary brand color') },
      { label: 'Primary brand color', ok: text('Primary brand color') },
      { label: 'Logo URL', ok: text('Logo URL') },
      { label: 'Address', ok: text('Address') },
      { label: 'Address line 2', ok: text('Address line 2') },
      { label: 'Postal code & city', ok: text('Postal code & city') },
      { label: 'Country', ok: text('Country') },
      { label: 'NIP', ok: text('NIP') },
      { label: 'REGON', ok: text('REGON') },
      { label: 'KRS', ok: text('KRS') },
      { label: 'Instagram', ok: text('Instagram') },
      { label: 'Facebook', ok: text('Facebook') },
      { label: 'TikTok', ok: text('TikTok') },
      { label: 'YouTube', ok: text('YouTube') },
      { label: 'Tax ID', ok: text('Tax ID') },
      { label: 'VAT rate (%)', ok: text('VAT rate (%)') },
      { label: 'VAT increment', ok: stepper('Increment', 22) },
      { label: 'VAT decrement', ok: stepper('Decrement', 23) },
      { label: 'Returns window (days)', ok: text('Returns window (days)') },
      { label: 'Returns increment', ok: stepper('Increment', 25) },
      { label: 'Returns decrement', ok: stepper('Decrement', 26) },
      { label: 'Default low-stock threshold', ok: text('Default low-stock threshold') },
      { label: 'Low stock increment', ok: stepper('Increment', 28) },
      { label: 'Low stock decrement', ok: stepper('Decrement', 29) },
      { label: 'Send recovery emails', ok: button('Send recovery emails') },
      { label: 'Abandonment threshold (hours)', ok: text('Abandonment threshold (hours)') },
      { label: 'Abandonment increment', ok: stepper('Increment', 32) },
      { label: 'Abandonment decrement', ok: stepper('Decrement', 33) },
      { label: 'Enable gift cards', ok: button('Enable gift cards') },
      { label: 'Enable store credit', ok: button('Enable store credit') },
      { label: 'Value of 1 USD', ok: text('Value of 1 USD') },
      { label: 'USD increment', ok: stepper('Increment', 37) },
      { label: 'USD decrement', ok: stepper('Decrement', 38) },
      { label: 'Value of 1 PLN', ok: text('Value of 1 PLN') },
      { label: 'PLN increment', ok: stepper('Increment', 40) },
      { label: 'PLN decrement', ok: stepper('Decrement', 41) },
      { label: 'Value of 1 EUR', ok: text('Value of 1 EUR') },
      { label: 'EUR increment', ok: stepper('Increment', 43) },
      { label: 'EUR decrement', ok: stepper('Decrement', 44) },
      { label: 'Save changes', ok: save },
    ]

    await trailFrom(page, () => storeNameField.focus(), (trail) => {
      const sequence = collapseConsecutive(sequenceFromStoreName(trail, storeName, save))
      expectOrder(sequence, expected)

      for (const hidden of [
        'Shown on invoices and used as the sender for store emails.',
        'These details appear on customer invoices.',
        'VAT / company tax identifier, e.g. PL1234567890.',
        'Gross-inclusive VAT rate applied to invoices, 0–100.',
        'Registered company name, shown on invoices and in the storefront footer.',
        'Business registry numbers shown in the storefront footer where required. Leave blank if not applicable.',
        'Full profile URL or handle — rendered as footer icons. Leave blank to hide.',
        'The wordmark + tagline shown in the header and footer. The store name above is used as the brand name.',
        'Short line shown under the logo in the footer.',
        'Sender display name for transactional emails. Leave blank to use the store name.',
        'Buttons, links and accents across the storefront. Dark shades are auto-adjusted for contrast. Leave blank for the default theme.',
        'Optional image URL for your logo. Leave blank to use the default wordmark.',
        'Customer return (RMA) policy.',
        'Days after delivery during which a return can be requested. 0 disables returns store-wide.',
        'Store-wide inventory alerting defaults.',
        'Applied to products without their own threshold. Leave empty to disable the global default.',
        'Email signed-in customers a one-click link to restore a cart they left behind.',
        'When on, eligible customers get one recovery email per abandoned cart.',
        'How many hours a cart must sit unchanged before it counts as abandoned (1–720).',
        'Both ship disabled — turn them on when checkout should accept them.',
        'When on, customers can redeem gift-card codes at checkout.',
        'When on, signed-in customers can pay with their store-credit balance at checkout.',
        'Used only for B2B pay-on-account credit when a company buys in a currency other than its billing currency. Enter each rate as the value of one unit against a shared reference (e.g. USD=1, EUR=1.08, PLN=0.25). Leave a currency blank to disallow pay-on-account in it.',
        '#16a34a',
        'No global default',
        'Not convertible',
        'Increase',
        'Decrease',
        'Show popup',
        'Admin Dashboard',
        'Switch language',
        'Back to store',
        'Dashboard',
        'Settings',
      ]) {
        expect(
          sequence.filter(stop => stop.name === hidden),
          `${hidden} is not part of the visible tab order: ${JSON.stringify(sequence)}`,
        ).toEqual([])
      }
      expect(
        sequence.filter(stop => stop.name === ''),
        `every stop needs a name: ${JSON.stringify(sequence)}`,
      ).toEqual([])
      expect(
        sequence.filter(stop => stop.role === 'combobox'),
        `bubble select must stay out of the trail: ${JSON.stringify(sequence)}`,
      ).toEqual([])
      expect(
        sequence.filter(stop => stop.role === 'link'),
        `admin chrome links must stay out of the trail: ${JSON.stringify(sequence)}`,
      ).toEqual([])
    })
  })
})
