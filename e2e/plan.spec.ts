import { LONG_DAY } from './support/fixtures.ts'
import { gotItIfShown, tab } from './support/flows.ts'
import {
  expectNoClipping,
  expectNoTruncation,
  expectSmallScreenReady,
  expectTextMin,
  screenshot,
} from './support/layout.ts'
import { expect, test } from './support/test.ts'

test.describe('Plan', () => {
  test.beforeEach(async ({ page, openApp }) => {
    await openApp({ route: '#/plan' })
    await expect(page.getByRole('heading', { name: /^Day \d+ of \d+$/ })).toBeVisible()
  })

  test('shows where the block stands, the coach note with its disclaimer and the four weeks', async ({
    page,
  }) => {
    await expect(page.getByText(/days left/)).toBeVisible()
    await expect(page.getByRole('heading', { name: "Coach's note" })).toBeVisible()
    await expect(page.getByText('General training guidance, not medical advice.')).toBeVisible()
    await expect(page.getByRole('heading', { name: 'The four weeks' })).toBeVisible()
    await expect(page.getByText('Deload')).toBeVisible()
    await expect(page.locator('[aria-current="step"]')).toHaveCount(1)
    await expectSmallScreenReady(page)
    await expectTextMin(page, 12)
    await screenshot(page, 'plan', { fullPage: true })
  })

  test('every workout opens to its exercises, and a long title wraps instead of being cut', async ({
    page,
  }) => {
    await expect(page.getByText('Workouts in this block')).toBeVisible()
    for (const title of ['Upper body push', 'Lower body', 'Upper body pull', LONG_DAY]) {
      await expect(page.getByRole('button', { name: new RegExp(title) }).first()).toBeVisible()
    }
    // The long title must be readable in full whatever the width.
    await expectNoTruncation(page)

    const row = page.getByRole('button', { name: new RegExp(LONG_DAY) })
    await row.click()
    await expect(row).toHaveAttribute('aria-expanded', 'true')
    await expect(page.getByText('Goblet Squat')).toBeVisible()
    await expect(page.getByText('Hollow Body Hold')).toBeVisible()
    await expectNoClipping(page.getByRole('main'))
    await expectSmallScreenReady(page)
    await screenshot(page, 'plan-day-preview', { fullPage: true })
  })

  test('"Start this day instead" begins that workout on Today', async ({ page }) => {
    await gotItIfShown(page)
    await page.getByRole('button', { name: 'Start this day instead' }).nth(1).click()
    await expect(page).toHaveURL(/#\/today$/)
    await expect(page.getByText('Workout in progress')).toBeVisible()
    await expect(page.getByRole('heading', { name: 'Lower body', level: 3 })).toBeVisible()
    await tab(page, 'Plan').tap()
    // Another workout is running: the other days offer no Start.
    await expect(page.getByRole('button', { name: 'Start this day instead' })).toHaveCount(0)
    // Today still shows the running workout after the round trip.
    await tab(page, 'Today').tap()
    await expect(page.getByText('Workout in progress')).toBeVisible()
  })
})
