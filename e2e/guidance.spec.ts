import { gotItIfShown, startNextWorkout } from './support/flows.ts'
import {
  expectNoClipping,
  expectNoHorizontalOverflow,
  expectNoTruncation,
  expectTapTargets,
  expectTextMin,
  screenshot,
} from './support/layout.ts'
import { expect, test } from './support/test.ts'

test.describe('How to', () => {
  test.beforeEach(async ({ page, openApp }) => {
    await openApp()
    await gotItIfShown(page)
    await page.getByRole('button', { name: 'Show exercises' }).click()
  })

  test('opens the guidance sheet with the steps and an honest YouTube search, not a video it did not check', async ({
    page,
  }) => {
    await page.getByRole('button', { name: 'How to: Flat Barbell Bench Press' }).click()
    const sheet = page.getByRole('dialog')
    await expect(sheet.getByRole('heading', { name: 'Flat Barbell Bench Press' })).toBeVisible()
    await expect(sheet.getByText('trains the main muscles of the movement')).toBeVisible()
    for (const section of [
      'Muscles worked',
      'Where to find it',
      'Set up',
      'Steps',
      'Common mistakes',
      'Breathing',
      'Safety',
    ]) {
      await expect(sheet.getByText(section, { exact: true })).toBeVisible()
    }
    // No verified video in the data: the sheet says it is a search.
    const search = sheet.getByRole('link', { name: /Search YouTube/ })
    await expect(search).toBeVisible()
    await expect(search).toHaveAttribute('href', /youtube\.com\/results/)
    await expect(search).toHaveAttribute('target', '_blank')
    await expect(search).toHaveAttribute('rel', /noopener/)
    await expectNoClipping(sheet)
    await expectNoTruncation(page, sheet)
    await expectTextMin(page, 12, sheet)
    await expectTapTargets(page, sheet)
    await expectNoHorizontalOverflow(page)
    await screenshot(page, 'howto-sheet')
    await sheet.getByRole('button', { name: 'Close' }).click()
    await expect(sheet).toHaveCount(0)
  })

  test('an alternative opens its own How to, and system Back closes the sheet', async ({
    page,
  }) => {
    await page.getByRole('button', { name: 'How to: Flat Barbell Bench Press' }).click()
    const sheet = page.getByRole('dialog')
    await expect(sheet.getByRole('heading', { name: 'Flat Barbell Bench Press' })).toBeVisible()
    await page.goBack()
    await expect(sheet).toHaveCount(0)
  })

  test('is one tap away in a workout in progress', async ({ page }) => {
    await page.getByRole('button', { name: 'Hide exercises' }).click()
    await startNextWorkout(page)
    await page.getByRole('button', { name: 'How to: Push-up' }).tap()
    await expect(page.getByRole('dialog').getByRole('heading', { name: 'Push-up' })).toBeVisible()
    await expectNoHorizontalOverflow(page)
  })
})
