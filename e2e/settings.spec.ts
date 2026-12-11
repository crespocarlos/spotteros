import { SESSION_KEY } from './support/fakeSupabase.ts'
import { tab } from './support/flows.ts'
import {
  expectNoClipping,
  expectNoHorizontalOverflow,
  expectSmallScreenReady,
  expectTapTargets,
  expectTextMin,
  screenshot,
} from './support/layout.ts'
import { expect, test } from './support/test.ts'

const openSettings = async (page: import('@playwright/test').Page) => {
  await page.getByRole('button', { name: 'Settings' }).click()
  const sheet = page.getByRole('dialog')
  await expect(sheet.getByRole('heading', { name: 'Sam' })).toBeVisible()
  return sheet
}

test.describe('Settings', () => {
  test.beforeEach(async ({ openApp }) => {
    await openApp()
  })

  test('the sheet lists every row at 44 px or more and the version', async ({ page }) => {
    const sheet = await openSettings(page)
    for (const row of [
      'Preferences',
      'Privacy',
      'Export my data',
      'Help and glossary',
      'Sign out',
      'Delete my account',
    ]) {
      await expect(sheet.getByRole('button', { name: row })).toBeVisible()
    }
    await expect(sheet.getByText(/^Version /)).toBeVisible()
    await expect(sheet.getByText('sam@example.test')).toBeVisible()
    await expectTapTargets(page, sheet)
    await expectNoClipping(sheet)
    await expectTextMin(page, 12, sheet)
    await screenshot(page, 'settings-sheet')
    await sheet.getByRole('button', { name: 'Help and glossary' }).click()
    await expect(sheet.getByText('Sets × reps')).toBeVisible()
    await expectNoHorizontalOverflow(page)
    await screenshot(page, 'settings-glossary')
  })

  test('Preferences is one page with a sticky save bar, and the days control is the one-row control', async ({
    page,
    fake,
  }) => {
    const sheet = await openSettings(page)
    await sheet.getByRole('button', { name: 'Preferences' }).click()
    await expect(page.getByRole('heading', { name: 'Update preferences' }).first()).toBeVisible()
    // Saved answers are filled in.
    const days = page.getByRole('radiogroup', { name: 'Days per week' })
    await expect(days.getByRole('radio', { name: '4', exact: true })).toHaveAttribute(
      'aria-checked',
      'true',
    )
    const boxes = await days
      .getByRole('radio')
      .evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().top)))
    expect(new Set(boxes).size, 'the days sit in one row').toBe(1)

    // Nothing changed: nothing to save.
    const save = page.getByRole('button', { name: /No changes|Update preferences/ }).last()
    await expect(save).toBeDisabled()

    // The save bar stays at the bottom of the screen while the long page scrolls under it.
    const bar = page.locator('[data-sticky-actions]')
    await page.evaluate(() => window.scrollTo(0, 0))
    const topBox = await bar.boundingBox()
    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight / 2))
    const midBox = await bar.boundingBox()
    const viewport = page.viewportSize()
    expect(topBox && midBox && viewport).toBeTruthy()
    expect(Math.abs((topBox?.y ?? 0) - (midBox?.y ?? 1))).toBeLessThanOrEqual(1)
    expect((midBox?.y ?? 0) + (midBox?.height ?? 0)).toBeLessThanOrEqual(viewport?.height ?? 0)

    await page.getByRole('radio', { name: '5', exact: true }).click()
    await expect(save).toBeEnabled()
    await expectSmallScreenReady(page)
    await expectNoClipping(page.locator('form'))
    await screenshot(page, 'preferences', { fullPage: true })

    await save.click()
    await expect.poll(() => fake.callsOf('save_profile').length).toBe(1)
    expect(fake.callsOf('save_profile')[0]?.args.mode).toBe('update')
    expect(fake.callsOf('save_profile')[0]?.args.profile).toMatchObject({
      days_min: 5,
      days_max: 5,
    })
    // Back on Today.
    await expect(page.getByRole('navigation', { name: 'Main' })).toBeVisible()
  })

  test('Back from Preferences returns to the tab it came from', async ({ page }) => {
    await tab(page, 'Plan').tap()
    const sheet = await openSettings(page)
    await sheet.getByRole('button', { name: 'Preferences' }).click()
    await page.getByRole('button', { name: /Back/ }).first().click()
    await expect(page).toHaveURL(/#\/plan$/)
  })

  test('Export and Delete sheets render; Delete asks for the typed word and is not run', async ({
    page,
    fake,
  }) => {
    let sheet = await openSettings(page)
    await sheet.getByRole('button', { name: 'Export my data' }).click()
    sheet = page.getByRole('dialog')
    await expect(sheet.getByRole('heading', { name: 'Export my data' })).toBeVisible()
    await expectSmallScreenReady(page)
    await expectNoClipping(sheet)
    await screenshot(page, 'export-sheet')
    await sheet.getByRole('button', { name: /Cancel|Close/ }).click()

    sheet = await openSettings(page)
    await sheet.getByRole('button', { name: 'Delete my account' }).click()
    sheet = page.getByRole('dialog')
    await expect(sheet.getByRole('heading', { name: 'Delete my account' })).toBeVisible()
    const confirm = sheet.getByRole('button', { name: 'Delete my account and data' })
    await expect(confirm).toBeVisible()
    await expectSmallScreenReady(page)
    await expectNoClipping(sheet)
    await screenshot(page, 'delete-sheet')
    // Not run: the typed word is missing, so the button does nothing.
    await confirm.click()
    expect(fake.callsOf('delete_my_account')).toHaveLength(0)
  })

  test('Privacy opens the notice page, and Back returns', async ({ page }) => {
    const sheet = await openSettings(page)
    await sheet.getByRole('button', { name: 'Privacy' }).click()
    await expect(page).toHaveURL(/#\/privacy$/)
    await expect(page.getByRole('heading', { name: /privacy/i }).first()).toBeVisible()
    await expectSmallScreenReady(page)
    await screenshot(page, 'privacy-page', { fullPage: true })
    await page.getByRole('button', { name: /Back/ }).first().click()
    await expect(page).toHaveURL(/#\/today$/)
  })

  test('Sign out clears the device and shows the sign-in screen', async ({ page }) => {
    const sheet = await openSettings(page)
    await sheet.getByRole('button', { name: 'Sign out' }).click()
    await expect(
      page.getByText('Invite-only. Sign in with the email address you were invited with.'),
    ).toBeVisible()
    // Sign-out may still navigate after the screen shows: poll, so a destroyed context is retried.
    await expect
      .poll(() =>
        page.evaluate((key) => localStorage.getItem(key), SESSION_KEY).catch(() => 'navigating'),
      )
      .toBeNull()
  })
})
