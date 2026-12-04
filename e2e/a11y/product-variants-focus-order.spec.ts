// WCAG 2.4.3 Focus Order — the variants section on the product edit page
// (/admin/products/[id]/edit): the options editor, the one matrix row, and
// Save variants. The product form on that page (Back to products through the
// image file input) is covered by product-edit-focus-order.spec.ts. Checkout
// is covered by checkout-focus-order.spec.ts; login, password recovery,
// personal sign-up, account profile, and account security by
// auth-focus-order.spec.ts; the add-address dialog by
// address-focus-order.spec.ts; the new-category dialog by
// category-focus-order.spec.ts; the new-collection dialog by
// collection-focus-order.spec.ts; the new-product page by
// product-focus-order.spec.ts. Axe cannot verify tab order; this spec is
// the guardrail (see e2e/a11y/sweep.ts). The other admin routes stay
// uncovered.
import { expect, test, type Page } from '@playwright/test'
import { ApiClient } from '../fixtures/apiClient'
import { KNOWN_ADMIN } from '../fixtures/testUser'
import { collectFocusTrail, indexOfFocusStop, type FocusStop } from '../helpers/focusTrail'

test.use({ storageState: { cookies: [], origins: [] } })
test.setTimeout(120_000)

// One saved option with one value, then the one matrix row, then Save
// variants: 16 stops. Move option up and Move option down are disabled on a
// single option, so they are not stops. This is a page in the admin layout,
// not a trapped dialog — Tab leaves the section after Save variants and does
// not wrap inside it. collectFocusTrail throws when one stop repeats 6 times.
// 16 steps still includes Save variants and does not continue into the
// sidebar (the product-form spec's 36 steps walks past this section).
const VARIANTS_TAB_STEPS = 16

type ExpectedStop = {
  label: string
  ok: (stop: FocusStop, index: number) => boolean
}

function sequenceFromOptionName(
  trail: FocusStop[],
  optionName: (stop: FocusStop) => boolean,
  save: (stop: FocusStop) => boolean,
): FocusStop[] {
  const first = trail.findIndex(optionName)
  if (first === -1) return trail
  const last = trail.findIndex((stop, index) => index >= first && save(stop))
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
    validate(await collectFocusTrail(page, { maxSteps: VARIANTS_TAB_STEPS }))
  }).toPass({ timeout: 15_000 })
}

test.describe('Product variants section focus order', () => {
  test('tabs the variants section from Option name through Save variants @smoke', async ({ page }) => {
    const api = await ApiClient.create()
    const runId = Date.now()
    const productName = `E2E Variants Focus ${runId}`
    const slug = `e2e-variants-focus-${runId}`
    const optionName = `Hue${runId}`
    let adminToken = ''
    let productId: number | null = null

    try {
      // Tokens rotate, so each context gets its own login.
      const { accessToken, refreshCookie } = await api.loginViaApi(
        KNOWN_ADMIN.email,
        KNOWN_ADMIN.password,
      )
      adminToken = accessToken
      // Physical product: stock 0, no images, gift card left off. One option,
      // one value, one persisted variant — a second value would add a row.
      const product = await api.createProduct(adminToken, {
        name: productName,
        slug,
        price_usd: 12,
        price_pln: 48,
        price_eur: 11,
        stock: 0,
      })
      productId = product.id
      await api.createProductVariants(adminToken, productId, {
        options: [{
          name: optionName,
          position: 0,
          values: [{ value: 'Red', position: 0 }],
        }],
        variants: [{
          option_values: ['Red'],
          sku: `E2E-${runId}`,
          initial_stock: 0,
          is_active: true,
        }],
      })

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
      // 60s: the edit route pays the Vite compile, and the variants query is
      // separate from the product query. "Edit product" and "Variants" render
      // before the options editor is seeded; the option name field showing
      // this option is the ready signal.
      const optionNameField = page.getByTestId('product-option-0-name')
      await expect(optionNameField).toBeVisible({ timeout: 60_000 })
      await expect(optionNameField).toHaveValue(optionName, { timeout: 60_000 })

      const button = (name: string) => (stop: FocusStop) => stop.role === 'button' && stop.name === name
      const text = (name: string) => (stop: FocusStop) => stop.role === 'textbox' && stop.name === name
      // focusTrail reads the <label> text. The required asterisk is CSS
      // generated content, so the trail's name is "Option name" (Playwright's
      // accessible name includes the asterisk).
      const optionNameStop = (stop: FocusStop) => stop.role === 'textbox' && stop.name === 'Option name'
      // USwitch is a <button role="switch">. focusTrail reports a <button> as
      // "button" even when the attribute is switch.
      const active = (stop: FocusStop) => stop.role === 'button' && stop.name === 'Active'
      const saveVariants = (stop: FocusStop) => stop.role === 'button' && stop.name === 'Save variants'

      // Template order for one saved option with one value, English UI, image
      // popover closed, no gallery images. The existing row shows read-only
      // stock, so Initial stock is absent. The product form is before this
      // section. The admin sidebar is after Save variants.
      const expected: ExpectedStop[] = [
        { label: 'Option name', ok: optionNameStop },
        { label: 'Option name (PL)', ok: text('Option name (PL)') },
        { label: 'Remove option', ok: button('Remove option') },
        { label: 'Value', ok: text('Value') },
        { label: 'Value (PL)', ok: text('Value (PL)') },
        { label: 'Remove value', ok: button('Remove value') },
        { label: 'Add value', ok: button('Add value') },
        { label: 'Add option', ok: button('Add option') },
        { label: 'SKU', ok: text('SKU') },
        // UInputNumber's stepper buttons are not tab stops (tabindex -1). On
        // the product form each currency was one textbox named with the field
        // label; the matrix row is the same control.
        { label: 'USD', ok: text('USD') },
        { label: 'PLN', ok: text('PLN') },
        { label: 'EUR', ok: text('EUR') },
        { label: 'Pick variant image', ok: button('Pick variant image') },
        { label: 'Active', ok: active },
        { label: 'Remove variant', ok: button('Remove variant') },
        { label: 'Save variants', ok: saveVariants },
      ]

      await trailFrom(
        page,
        () => optionNameField.focus(),
        (trail) => {
          const sequence = sequenceFromOptionName(trail, optionNameStop, saveVariants)
          expectOrder(sequence, expected)

          for (const hidden of [
            'Back to products',
            'Name',
            'Cancel',
            'Save',
            'Drop images here or click to choose',
            'Save & continue',
            'Stock',
            'Initial stock',
            'e.g. Color',
            'np. Kolor',
            'e.g. Red',
            'np. Czerwony',
            'No image',
            'Move option up',
            'Move option down',
          ]) {
            expect(
              sequence.filter(stop => stop.name === hidden),
              `${hidden} is not part of the variants tab order: ${JSON.stringify(sequence)}`,
            ).toEqual([])
          }
          expect(
            sequence.filter(stop => stop.name.includes('No gallery images yet')),
            `the closed image popover must stay out of the trail: ${JSON.stringify(sequence)}`,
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
