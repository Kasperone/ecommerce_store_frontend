// WCAG 2.4.3 Focus Order — the CMS editor for the existing English home page.
// Form mode, promo strip selected, draft clean. The cycle is the admin
// main landmark. Add section, publish, and version history have their own
// specs. Do not change a control.
import { expect, test, type Page } from '@playwright/test'
import { ApiClient } from '../fixtures/apiClient'
import { KNOWN_ADMIN } from '../fixtures/testUser'
import { collectFocusTrail, indexOfFocusStop, type FocusStop } from '../helpers/focusTrail'

test.use({ storageState: { cookies: [], origins: [] } })
test.setTimeout(120_000)

// 27 collapsed stops. Each datetime-local is recorded 7 times (6 extra).
// 27 + 6 + 6 = 39. That raw pass ends on the product name link.
// repeatLimit is above the 7 recordings of one datetime field.
const FORM_TAB_STEPS = 39
const REPEAT_LIMIT = 8

type ExpectedStop = {
  label: string
  ok: (stop: FocusStop, index: number) => boolean
}

function sequenceFrom(
  trail: FocusStop[],
  start: (stop: FocusStop) => boolean,
  end: (stop: FocusStop) => boolean,
): FocusStop[] {
  const first = trail.findIndex(start)
  if (first === -1) return trail
  const last = trail.findIndex((stop, index) => index >= first && end(stop))
  return last === -1 ? trail.slice(first) : trail.slice(first, last + 1)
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

test.describe('CMS page editor focus order', () => {
  async function openEnglishHome(page: Page): Promise<void> {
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
      const row = await api.getPageRow('home', 'en')
      expect(row, 'English home page must already exist').not.toBeNull()
      expect(row!.status).toBe('published')
      expect(row!.draft_layout.sections.map(section => section.type)).toEqual([
        'promo-strip',
        'collection-list',
        'product-grid',
      ])
      await page.goto(`/admin/pages/${row!.id}`)
    }
    finally {
      await api.dispose()
    }
  }

  test('tabs the English home editor from Back to pages through the product name link @smoke', async ({ page }) => {
    await openEnglishHome(page)
    const main = page.getByRole('main')
    const back = main.getByRole('link', { name: 'Back to pages', exact: true })
    await expect(back).toBeVisible({ timeout: 60_000 })
    await page.waitForLoadState('networkidle', { timeout: 15_000 }).catch(() => {})

    await expect(main.getByRole('heading', { level: 1 })).toContainText('/home', { timeout: 15_000 })
    await expect(main.getByText('Home · EN', { exact: true })).toBeVisible({ timeout: 15_000 })
    await expect(main.getByRole('tab', { name: 'Form', exact: true })).toBeVisible({ timeout: 15_000 })
    await expect(main.getByRole('button', { name: 'Promo strip', exact: true })).toBeVisible({ timeout: 15_000 })
    await expect(main.getByRole('button', { name: 'Collection list', exact: true })).toBeVisible({ timeout: 15_000 })
    await expect(main.getByRole('button', { name: 'Product grid Featured products', exact: true })).toBeVisible({ timeout: 15_000 })

    const textField = main.getByRole('textbox', { name: 'Text', exact: true })
    const linkField = main.getByRole('textbox', { name: 'Link', exact: true })
    const colorSwatch = page.getByTestId('setting-color-bg_color')
    const colorHex = page.getByTestId('setting-color-hex-bg_color')
    const dismissible = main.getByRole('switch', { name: 'Dismissible', exact: true })
    await expect(textField).toBeVisible({ timeout: 15_000 })
    await expect(textField).toHaveValue('', { timeout: 5_000 })
    await expect(colorSwatch).toBeVisible({ timeout: 15_000 })
    await expect(colorSwatch).toHaveValue('#000000', { timeout: 5_000 })
    await expect(colorHex).toBeVisible({ timeout: 15_000 })
    await expect(colorHex).toHaveValue('', { timeout: 5_000 })
    await expect(linkField).toBeVisible({ timeout: 15_000 })
    await expect(linkField).toHaveValue('', { timeout: 5_000 })
    await expect(dismissible).toBeVisible({ timeout: 15_000 })
    await expect(dismissible).not.toBeChecked({ timeout: 5_000 })
    await expect(main.locator('input[type="datetime-local"]')).toHaveCount(2, { timeout: 5_000 })

    const moveUp = main.getByRole('button', { name: 'Move up', exact: true })
    const moveDown = main.getByRole('button', { name: 'Move down', exact: true })
    await expect(moveUp).toHaveCount(3, { timeout: 5_000 })
    await expect(moveUp.nth(0)).toBeDisabled({ timeout: 5_000 })
    await expect(moveDown.nth(2)).toBeDisabled({ timeout: 5_000 })
    await expect(main.getByRole('button', { name: 'Save draft', exact: true })).toBeDisabled({ timeout: 5_000 })
    await expect(main.getByRole('button', { name: 'Select options', exact: true })).toBeDisabled({ timeout: 15_000 })
    await expect(page.getByTestId('product-card-name')).toBeVisible({ timeout: 15_000 })

    const button = (name: string) => (stop: FocusStop) => stop.role === 'button' && stop.name === name
    const text = (name: string) => (stop: FocusStop) => stop.role === 'textbox' && stop.name === name
    const link = (name: string) => (stop: FocusStop) => stop.role === 'link' && stop.name === name
    const buttonAt = (name: string, at: number) => (stop: FocusStop, index: number) =>
      index === at && stop.role === 'button' && stop.name === name
    const textId = (name: string, testId: string) => (stop: FocusStop) =>
      stop.role === 'textbox' && stop.name === name && stop.testId === testId
    const linkId = (name: string, testId: string) => (stop: FocusStop) =>
      stop.role === 'link' && stop.name === name && stop.testId === testId
    const backStop = link('Back to pages')
    const last = linkId('Demo Classic T-Shirt', 'product-card-name')

    const expected: ExpectedStop[] = [
      { label: 'Back to pages', ok: backStop },
      { label: 'Form', ok: button('Form') },
      { label: 'View live', ok: link('View live') },
      { label: 'Preview draft', ok: button('Preview draft') },
      { label: 'History', ok: button('History') },
      { label: 'Publish', ok: button('Publish') },
      { label: 'Add', ok: button('Add') },
      { label: 'Promo strip', ok: button('Promo strip') },
      { label: 'Move down (promo strip)', ok: buttonAt('Move down', 8) },
      { label: 'Remove section (promo strip)', ok: buttonAt('Remove section', 9) },
      { label: 'Collection list', ok: button('Collection list') },
      { label: 'Move up (collection list)', ok: buttonAt('Move up', 11) },
      { label: 'Move down (collection list)', ok: buttonAt('Move down', 12) },
      { label: 'Remove section (collection list)', ok: buttonAt('Remove section', 13) },
      { label: 'Product grid', ok: button('Product grid Featured products') },
      { label: 'Move up (product grid)', ok: buttonAt('Move up', 15) },
      { label: 'Remove section (product grid)', ok: buttonAt('Remove section', 16) },
      { label: 'Text', ok: text('Text') },
      { label: 'Background color', ok: textId('Background color', 'setting-color-bg_color') },
      { label: 'Background color hex', ok: textId('Background color', 'setting-color-hex-bg_color') },
      { label: 'Link', ok: text('Link') },
      { label: 'Dismissible', ok: button('Dismissible') },
      { label: 'Starts at', ok: text('Starts at') },
      { label: 'Ends at', ok: text('Ends at') },
      { label: 'Desktop', ok: button('Desktop') },
      { label: 'Product image', ok: linkId('Demo Classic T-Shirt', 'product-card-media') },
      { label: 'Product name', ok: last },
    ]

    await trailFrom(page, () => back.focus(), (trail) => {
      const sequence = collapseConsecutive(sequenceFrom(trail, backStop, last))
      expectOrder(sequence, expected)
      for (const hidden of [
        'Save draft',
        'Visual',
        'Tablet',
        'Mobile',
        'Select options',
        'Show popup',
      ]) {
        expect(
          sequence.filter(stop => stop.name === hidden),
          `${hidden} is not part of the visible tab order: ${JSON.stringify(sequence)}`,
        ).toEqual([])
      }
    })
  })
})
