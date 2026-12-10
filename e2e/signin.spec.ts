import { loadBrand } from '../frontend/brand-config.ts'
import {
  expectNoClipping,
  expectSmallScreenReady,
  expectTextMin,
  screenshot,
} from './support/layout.ts'
import { expect, test } from './support/test.ts'

// The build under test carries the deployment's own name (instance/README.md).
const brand = loadBrand(new URL('../instance/', import.meta.url))

test.describe('sign-in screen', () => {
  test('says it is invite-only, links the privacy notice and takes an email code', async ({
    page,
    openApp,
  }) => {
    await openApp({ signedIn: false })
    await expect(page.getByRole('heading', { name: brand.name })).toBeVisible()
    await expect(
      page.getByText('Invite-only. Sign in with the email address you were invited with.'),
    ).toBeVisible()
    await expect(page.getByText(/not medical advice/i).first()).toBeVisible()

    const email = page.getByLabel('Email')
    await expect(email).toHaveAttribute('type', 'email')
    await expect(email).toHaveAttribute('inputmode', 'email')
    await expect(email).toHaveAttribute('autocomplete', 'email')
    await expect(email).toHaveAttribute('autocapitalize', 'off')
    // 16 px at least, or iOS zooms the page when the field is focused.
    const size = await email.evaluate((el) => Number.parseFloat(getComputedStyle(el).fontSize))
    expect(size).toBeGreaterThanOrEqual(16)

    await expectSmallScreenReady(page)
    await expectTextMin(page, 12)
    await expectNoClipping(page.locator('main, #app'))
    await screenshot(page, 'signin')

    // The code step: the field is one-time-code, numeric, six digits.
    await email.fill('sam@example.test')
    await page.getByRole('button', { name: 'Email me a code' }).click()
    const code = page.getByLabel('Code')
    await expect(code).toBeVisible()
    await expect(code).toHaveAttribute('inputmode', 'numeric')
    await expect(code).toHaveAttribute('autocomplete', 'one-time-code')
    await expect(code).toHaveAttribute('maxlength', '6')
    await expectSmallScreenReady(page)
    await screenshot(page, 'signin-code')
  })

  test('the privacy notice opens while signed out and goes back', async ({ page, openApp }) => {
    await openApp({ signedIn: false })
    await page.getByRole('link', { name: 'Privacy' }).click()
    await expect(page).toHaveURL(/#\/privacy$/)
    await expect(page.getByRole('heading', { name: /privacy/i }).first()).toBeVisible()
    await expectSmallScreenReady(page)
    await screenshot(page, 'privacy-public', { fullPage: true })
  })
})
