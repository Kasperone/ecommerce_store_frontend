// WCAG 2.4.3 Focus Order — the CMS editor for a draft page whose only
// section is a promo strip. The e2e database does not load the demo
// homepage, so this spec creates that one page and deletes it afterwards.
// The focus walk does not save, publish, or add a section. Form mode, draft
// clean. The cycle is the admin main landmark.
import { expect, test, type Page } from '@playwright/test'
import { ApiClient } from '../fixtures/apiClient'
import { KNOWN_ADMIN } from '../fixtures/testUser'
import { collectFocusTrail, indexOfFocusStop, type FocusStop } from '../helpers/focusTrail'

test.use({ storageState: { cookies: [], origins: [] } })
test.setTimeout(120_000)

// Back, Form, Preview draft, History, Publish, Add, Promo strip,
// Remove section, Text, color swatch, hex, Link, Dismissible, Starts at,
// Ends at, Desktop. 16 stops. Each datetime-local adds 6 extra recordings.
// 16 + 6 + 6 = 28. A draft has no View live link. The only section disables
// both move buttons. An empty promo strip renders no preview control.
// repeatLimit is above the 7 recordings of one datetime field.
const FORM_TAB_STEPS = 28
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
  async function openPromoStripDraft(page: Page): Promise<{ api: ApiClient, pageId: number, token: string }> {
    const api = await ApiClient.create()
    const { refreshCookie, accessToken } = await api.loginViaApi(KNOWN_ADMIN.email, KNOWN_ADMIN.password)
    await page.context().addCookies([{
      name: refreshCookie.name,
      value: refreshCookie.value,
      domain: refreshCookie.domain,
      path: refreshCookie.path,
      httpOnly: refreshCookie.httpOnly,
      secure: refreshCookie.secure,
      sameSite: refreshCookie.sameSite,
    }])
    const created = await api.createPage(accessToken, {
      slug: `e2e-focus-cms-${Date.now()}`,
      type: 'standard',
      locale: 'en',
      sections: [{ type: 'promo-strip', settings: { text: '' } }],
    })
    await page.goto(`/admin/pages/${created.id}`)
    return { api, pageId: created.id, token: accessToken }
  }

  test('tabs a promo-strip draft from Back to pages through Desktop @smoke', async ({ page }) => {
    const opened = await openPromoStripDraft(page)
    try {
      const main = page.getByRole('main')
      const back = main.getByRole('link', { name: 'Back to pages', exact: true })
      await expect(back).toBeVisible({ timeout: 60_000 })
      await page.waitForLoadState('networkidle', { timeout: 15_000 }).catch(() => {})

      await expect(main.getByText('Standard · EN', { exact: true })).toBeVisible({ timeout: 15_000 })
      await expect(main.getByRole('tab', { name: 'Form', exact: true })).toBeVisible({ timeout: 15_000 })
      await expect(main.getByRole('button', { name: 'Promo strip', exact: true })).toBeVisible({ timeout: 15_000 })
      await expect(main.getByRole('link', { name: 'View live', exact: true })).toHaveCount(0)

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

      await expect(main.getByRole('button', { name: 'Move up', exact: true })).toBeDisabled({ timeout: 5_000 })
      await expect(main.getByRole('button', { name: 'Move down', exact: true })).toBeDisabled({ timeout: 5_000 })
      await expect(main.getByRole('button', { name: 'Save draft', exact: true })).toBeDisabled({ timeout: 5_000 })

      const button = (name: string) => (stop: FocusStop) => stop.role === 'button' && stop.name === name
      const text = (name: string) => (stop: FocusStop) => stop.role === 'textbox' && stop.name === name
      const link = (name: string) => (stop: FocusStop) => stop.role === 'link' && stop.name === name
      const textId = (name: string, testId: string) => (stop: FocusStop) =>
        stop.role === 'textbox' && stop.name === name && stop.testId === testId
      const backStop = link('Back to pages')
      const desktop = button('Desktop')

      const expected: ExpectedStop[] = [
        { label: 'Back to pages', ok: backStop },
        { label: 'Form', ok: button('Form') },
        { label: 'Preview draft', ok: button('Preview draft') },
        { label: 'History', ok: button('History') },
        { label: 'Publish', ok: button('Publish') },
        { label: 'Add', ok: button('Add') },
        { label: 'Promo strip', ok: button('Promo strip') },
        { label: 'Remove section', ok: button('Remove section') },
        { label: 'Text', ok: text('Text') },
        { label: 'Background color', ok: textId('Background color', 'setting-color-bg_color') },
        { label: 'Background color hex', ok: textId('Background color', 'setting-color-hex-bg_color') },
        { label: 'Link', ok: text('Link') },
        { label: 'Dismissible', ok: button('Dismissible') },
        { label: 'Starts at', ok: text('Starts at') },
        { label: 'Ends at', ok: text('Ends at') },
        { label: 'Desktop', ok: desktop },
      ]

      await trailFrom(page, () => back.focus(), (trail) => {
        const sequence = collapseConsecutive(sequenceFrom(trail, backStop, desktop))
        expectOrder(sequence, expected)
        for (const hidden of [
          'Save draft',
          'View live',
          'Move up',
          'Move down',
          'Visual',
          'Tablet',
          'Mobile',
          'Show popup',
        ]) {
          expect(
            sequence.filter(stop => stop.name === hidden),
            `${hidden} is not part of the visible tab order: ${JSON.stringify(sequence)}`,
          ).toEqual([])
        }
      })
    }
    finally {
      await opened.api.deletePage(opened.token, opened.pageId)
      await opened.api.dispose()
    }
  })
})
