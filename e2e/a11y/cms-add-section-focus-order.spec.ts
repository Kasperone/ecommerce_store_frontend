// WCAG 2.4.3 Focus Order — the add-section dialog on the existing English
// home page. Picking a preset would insert a section, so this spec only
// tabs and then closes. There is no Cancel button.
import { expect, test, type Page } from '@playwright/test'
import { ApiClient } from '../fixtures/apiClient'
import { KNOWN_ADMIN } from '../fixtures/testUser'
import { collectFocusTrail, indexOfFocusStop, type FocusStop } from '../helpers/focusTrail'

test.use({ storageState: { cookies: [], origins: [] } })
test.setTimeout(120_000)

const DIALOG_TITLE = 'Add a section'

// Close plus 14 preset buttons. maxSteps = 15 + 1 = 16. Close is recorded
// twice, so repeatLimit is 3.
const FORM_TAB_STEPS = 16
const REPEAT_LIMIT = 3

// focusTrail reads textContent. Vue drops the whitespace between the two
// spans, so the preset name and the block name are joined.
const PRESETS = [
  'HeroHero',
  'SlideshowSlideshow',
  'Promo stripPromo strip',
  'Featured productsProduct grid',
  'Product carouselProduct carousel',
  'Featured productFeatured product',
  'Collection listCollection list',
  'Rich textRich text',
  'Image with textImage with text',
  'Image galleryImage gallery',
  'FAQFAQ',
  'Coupon calloutCoupon callout',
  'SpacerSpacer',
  'Custom HTMLCustom HTML',
] as const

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

test.describe('Add-section dialog focus order', () => {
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
      slug: `e2e-focus-add-${Date.now()}`,
      type: 'standard',
      locale: 'en',
      sections: [{ type: 'promo-strip', settings: { text: '' } }],
    })
    await page.goto(`/admin/pages/${created.id}`)
    return { api, pageId: created.id, token: accessToken }
  }

  test('opening Add a section traps focus on the presets, and Close restores Add @smoke', async ({ page }) => {
    const opened = await openPromoStripDraft(page)
    try {
      const main = page.getByRole('main')
      const opener = main.getByRole('button', { name: 'Add', exact: true })
      await expect(opener).toBeVisible({ timeout: 60_000 })
      await page.waitForLoadState('networkidle', { timeout: 15_000 }).catch(() => {})

      const dialog = page.getByRole('dialog', { name: DIALOG_TITLE })
      await expect(async () => {
        await opener.click({ timeout: 5_000 })
        await expect(dialog).toBeVisible({ timeout: 2_000 })
      }).toPass({ timeout: 30_000 })
      await expect(dialog.getByRole('button')).toHaveCount(15, { timeout: 15_000 })

      await expect.poll(() => focusInsideDialog(page), {
        timeout: 15_000,
        message: 'opening Add a section should move focus into the dialog',
      }).toBe(true)
      await page.keyboard.press('Shift+Tab')
      expect(await focusInsideDialog(page), `Shift+Tab left the dialog (${await describeFocus(page)})`).toBe(true)
      for (let step = 0; step < FORM_TAB_STEPS; step++) {
        await page.keyboard.press('Tab')
        expect(await focusInsideDialog(page), `Tab ${step + 1} left the dialog (${await describeFocus(page)})`).toBe(true)
      }

      const button = (name: string) => (stop: FocusStop) => stop.role === 'button' && stop.name === name
      const expected: ExpectedStop[] = [
        { label: 'Close', ok: button('Close') },
        ...PRESETS.map(name => ({ label: name, ok: button(name) })),
      ]

      await trailFrom(page, () => dialog.getByRole('button', { name: 'Close', exact: true }).focus(), (trail) => {
        const cycle = cycleFrom(collapseConsecutive(trail), button('Close'))
        expectCycle(cycle, expected)
      })

      await dialog.getByRole('button', { name: 'Close', exact: true }).click()
      await expect(dialog).toBeHidden({ timeout: 5_000 })
      await expect(opener).toBeFocused({ timeout: 5_000 })
      await expect(page.getByTestId('section-row-1')).toHaveCount(0, { timeout: 5_000 })
    }
    finally {
      await opened.api.deletePage(opened.token, opened.pageId)
      await opened.api.dispose()
    }
  })
})
