// WCAG 2.4.3 Focus Order — the product edit page (/admin/products/[id]/edit).
// Checkout is covered by checkout-focus-order.spec.ts; login, password
// recovery, personal sign-up, account profile, and account security by
// auth-focus-order.spec.ts; the add-address dialog by
// address-focus-order.spec.ts; the new-category dialog by
// category-focus-order.spec.ts; the new-collection dialog by
// collection-focus-order.spec.ts; the new-product page by
// product-focus-order.spec.ts. Axe cannot verify tab order; this spec is
// the guardrail (see e2e/a11y/sweep.ts). The variant matrix, the options
// editor, and Save variants are out of scope.
import { expect, test, type Page } from '@playwright/test'
import { ApiClient } from '../fixtures/apiClient'
import { KNOWN_ADMIN } from '../fixtures/testUser'
import { collectFocusTrail, indexOfFocusStop, type FocusStop } from '../helpers/focusTrail'

test.use({ storageState: { cookies: [], origins: [] } })
test.setTimeout(120_000)

// Back, both locale tabs, the English pane, the shared fields, the three
// prices, weight and the three dimensions (gift card off), Allow backorder,
// the tag field, Manage tags, Cancel, Save, then the image drop zone and its
// file input. Stock is create-only and the uploader sits after the form, so
// this is not the new-product sequence. This is a page in the admin layout,
// not a trapped dialog: Tab continues into the variants section, and
// collectFocusTrail throws when one stop repeats 6 times (a stuck focus, or
// a long walk into the matrix / the devtools frame). 36 steps still includes
// the file input and stops before that limit.
const FORM_TAB_STEPS = 36

type ExpectedStop = {
  label: string
  ok: (stop: FocusStop, index: number) => boolean
}

function sequenceFromBack(
  trail: FocusStop[],
  back: (stop: FocusStop) => boolean,
  end: (stop: FocusStop) => boolean,
): FocusStop[] {
  const first = trail.findIndex(back)
  if (first === -1) return trail
  const last = trail.findIndex((stop, index) => index >= first && end(stop))
  return last === -1 ? trail.slice(first) : trail.slice(first, last + 1)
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
    validate(await collectFocusTrail(page, { maxSteps: FORM_TAB_STEPS }))
  }).toPass({ timeout: 15_000 })
}

test.describe('Product edit page focus order', () => {
  test('tabs the edit page in order from Back to products through the image file input @smoke', async ({ page }) => {
    const api = await ApiClient.create()
    const runId = Date.now()
    const productName = `E2E Edit Focus ${runId}`
    const slug = `e2e-edit-focus-${runId}`
    let adminToken = ''
    let productId: number | null = null

    try {
      // Tokens rotate, so each context gets its own login.
      const { accessToken, refreshCookie } = await api.loginViaApi(
        KNOWN_ADMIN.email,
        KNOWN_ADMIN.password,
      )
      adminToken = accessToken
      // Physical product: no images, no options, gift card left off so weight
      // and the three dimensions stay in the form.
      const product = await api.createProduct(adminToken, {
        name: productName,
        slug,
        price_usd: 12,
        price_pln: 48,
        price_eur: 11,
      })
      productId = product.id

      await page.context().addCookies([{
        name: refreshCookie.name,
        value: refreshCookie.value,
        domain: refreshCookie.domain,
        path: refreshCookie.path,
        httpOnly: refreshCookie.httpOnly,
        secure: refreshCookie.secure,
        sameSite: refreshCookie.sameSite,
      }])

      // No ?created=1 — that banner's dismiss control is not part of this sequence.
      await page.goto(`/admin/products/${productId}/edit`)
      // 60s: the edit route pays the Vite compile, and the product query is
      // client-gated. "Edit product" is only the loading fallback; the English
      // name field showing this product is the ready signal.
      const englishName = page.locator('[data-locale-pane="en"]').locator('input').first()
      await expect(englishName).toBeVisible({ timeout: 60_000 })
      await expect(englishName).toHaveValue(productName, { timeout: 15_000 })

      const button = (name: string) => (stop: FocusStop) => stop.role === 'button' && stop.name === name
      const text = (name: string) => (stop: FocusStop) => stop.role === 'textbox' && stop.name === name
      // UCheckbox is a <button role="checkbox">, which focusTrail reports as
      // "button". A native checkbox would be "checkbox".
      const check = (name: string) => (stop: FocusStop) =>
        (stop.role === 'checkbox' || stop.role === 'button') && stop.name === name
      // focusTrail reads aria-label, then an <input>'s label, and never a
      // textarea's label, so Description and Meta description both have an empty
      // name. They are different stops; position tells them apart.
      const emptyTextarea = (at: number) => (stop: FocusStop, index: number) =>
        index === at && stop.role === 'textarea' && stop.name === ''
      // The back control is a link (UButton :to). focusTrail reports an <a> as
      // "link" even when another role is set.
      const back = (stop: FocusStop) => stop.role === 'link' && stop.name === 'Back to products'
      // The drop zone is the same accessible name as its file input. The input
      // is the later stop (role textbox); the zone is the button just before it.
      const fileInput = (stop: FocusStop) =>
        stop.role === 'textbox' && stop.name === 'Drop images here or click to choose'

      // Template order for an existing physical product, English pane showing,
      // gift card off, no image, tag manager closed, tag field empty. Stock is
      // absent. The inactive Polish pane (v-show) is not a stop. The admin
      // sidebar is outside this sequence. The disabled Add tag button is not a
      // stop while the field is empty. The variants section is after the file
      // input and is not part of this sequence.
      const expected: ExpectedStop[] = [
        { label: 'Back to products', ok: back },
        { label: 'English', ok: button('English') },
        { label: 'Polski', ok: button('Polski') },
        { label: 'Name', ok: text('Name') },
        { label: 'Description', ok: emptyTextarea(4) },
        { label: 'Meta title (SEO)', ok: text('Meta title (SEO)') },
        { label: 'Meta description', ok: emptyTextarea(6) },
        { label: 'Slug', ok: text('Slug') },
        { label: 'SKU', ok: text('SKU') },
        { label: 'Brand', ok: text('Brand') },
        { label: 'Condition', ok: button('Condition') },
        { label: 'GTIN', ok: text('GTIN') },
        { label: 'MPN', ok: text('MPN') },
        { label: 'Google Product Category', ok: text('Google Product Category') },
        { label: 'Category', ok: button('Category') },
        { label: 'Active', ok: check('Active') },
        { label: 'Featured', ok: check('Featured') },
        { label: 'Gift card', ok: check('Gift card') },
        { label: 'USD', ok: text('USD') },
        { label: 'PLN', ok: text('PLN') },
        { label: 'EUR', ok: text('EUR') },
        { label: 'Tax category', ok: button('Tax category') },
        { label: 'Weight (kg)', ok: text('Weight (kg)') },
        { label: 'Length (cm)', ok: text('Length (cm)') },
        { label: 'Width (cm)', ok: text('Width (cm)') },
        { label: 'Height (cm)', ok: text('Height (cm)') },
        { label: 'Allow backorder', ok: check('Allow backorder') },
        { label: 'Add a tag', ok: text('Add a tag') },
        { label: 'Manage tags', ok: button('Manage tags') },
        { label: 'Cancel', ok: button('Cancel') },
        { label: 'Save', ok: button('Save') },
        { label: 'Image drop zone', ok: button('Drop images here or click to choose') },
        { label: 'Image file input', ok: fileInput },
      ]

      await trailFrom(
        page,
        () => page.getByRole('link', { name: 'Back to products', exact: true }).focus(),
        (trail) => {
          const sequence = sequenceFromBack(trail, back, fileInput)
          expectOrder(sequence, expected)

          for (const hidden of [
            'Encyklopedia herbaty',
            'Opcjonalny opis',
            'Tytuł w wynikach wyszukiwania',
            'Opis w wynikach wyszukiwania',
            'Encyclopedia of Tea',
            'encyclopedia-of-tea',
            'Optional description',
            'ENCY-TEA-001',
            'e.g. Acme',
            'e.g. 00012345600012',
            'Manufacturer part number',
            'e.g. 5613',
            'Search-result title (defaults to the product name)',
            'Search-result snippet (defaults to the description)',
            'Show popup',
            'New',
            'No category',
            'Add',
            'Tag name',
            'Manage product tags',
            'Edit tag',
            'Delete tag',
            'No color',
            'Stock',
            'Save & continue',
            'Save variants',
            'Add option',
            'e.g. Color',
            'np. Kolor',
            'e.g. Red',
            'Initial stock',
            'Pick variant image',
            'Remove variant',
          ]) {
            expect(
              sequence.filter(stop => stop.name === hidden),
              `${hidden} is not part of the visible tab order: ${JSON.stringify(sequence)}`,
            ).toEqual([])
          }
          expect(
            sequence.filter(stop => stop.name.includes('from upload')),
            `replace/remove controls must stay out of the trail: ${JSON.stringify(sequence)}`,
          ).toEqual([])
        },
      )
    }
    finally {
      if (productId != null && adminToken) {
        await api.deleteProduct(adminToken, productId).catch(() => {})
      }
      await api.dispose()
    }
  })
})
