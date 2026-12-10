// The toast (Undo after a swipe or a cleared tail, Retry after a failed save) is a card inside the app column, above
// the timer pill and the tab bar, on every phone and on a desktop window. Pictures: e2e/screenshots/<project>/toast-*.png.
import type { Locator, Page } from '@playwright/test'
import { dayCard, gotItIfShown, startNextWorkout, swipe } from './support/flows.ts'
import {
  expectNoTruncation,
  expectTapTargets,
  expectTextMin,
  screenshot,
  settle,
} from './support/layout.ts'
import { expect, test } from './support/test.ts'

const TITLE = 'Upper body push'
const BENCH = 'Flat Barbell Bench Press'
const PUSH_UP = 'Push-up'

const circle = (page: Page, n: number): Locator =>
  page.getByRole('button', {
    name: new RegExp(
      `^(Confirm set ${n} of \\d+ for|Set ${n} of \\d+ for|Undo set ${n} for) ${BENCH}`,
    ),
  })

const begin = async (page: Page, openApp: () => Promise<void>): Promise<void> => {
  await openApp()
  await expect(dayCard(page, TITLE)).toBeVisible()
  await gotItIfShown(page)
  await startNextWorkout(page)
  await expect(page.locator('.animate-pulse')).toHaveCount(0)
  await settle(page)
}

const box = async (locator: Locator): Promise<{ l: number; r: number; t: number; b: number }> => {
  const r = await locator.evaluate((el) => {
    const x = el.getBoundingClientRect()
    return { l: x.left, r: x.right, t: x.top, b: x.bottom }
  })
  return r
}

/** The toast sits inside the app column, 12 px or more clear of the timer pill and the tab bar, with 44 px buttons and 12 px text. */
const expectToastPlaced = async (page: Page, toast: Locator): Promise<void> => {
  await settle(page)
  const t = await box(toast)
  const column = await box(page.locator('.max-w-lg.tab-pad'))
  expect(t.l, 'left edge in the column').toBeGreaterThanOrEqual(column.l - 1)
  expect(t.r, 'right edge in the column').toBeLessThanOrEqual(column.r + 1)
  const viewport = page.viewportSize()?.width ?? 0
  expect(t.r - t.l, 'never the whole window on a wide screen').toBeLessThanOrEqual(
    Math.min(viewport, 512) + 1,
  )
  const tabBar = await box(page.locator('.tab-bar'))
  expect(tabBar.t - t.b, 'gap above the tab bar').toBeGreaterThanOrEqual(12)
  const pill = page.locator('button', { hasText: '⏱' })
  if (await pill.isVisible().catch(() => false)) {
    const p = await box(pill)
    expect(p.t - t.b, 'gap above the timer pill').toBeGreaterThanOrEqual(12)
  }
  // Message on the left, the buttons grouped on the right, in that focus order.
  const message = await box(toast.locator('p'))
  const buttons = toast.getByRole('button')
  const count = await buttons.count()
  const last = await box(buttons.nth(count - 1))
  expect(message.r).toBeLessThanOrEqual(last.l)
  expect(Math.abs(last.r - (t.r - 12)), 'close button at the right padding').toBeLessThanOrEqual(3)
  await expectTapTargets(page, toast)
  await expectTextMin(page, 12, toast)
  await expectNoTruncation(page, toast)
}

test.describe('the toast in the app column', () => {
  test('Undo after sets are cleared', async ({ page, openApp }) => {
    await begin(page, openApp)
    for (const n of [1, 2, 3]) {
      await circle(page, n).tap()
      await page
        .getByRole('button', { name: 'Skip' })
        .tap({ timeout: 1_500 })
        .catch(() => {})
    }
    await circle(page, 2).tap()
    const toast = page.getByRole('status').filter({ hasText: 'sets cleared' })
    await expect(toast).toContainText('2 sets cleared')
    await expectToastPlaced(page, toast)
    await screenshot(page, 'toast-undo')
    await toast.getByRole('button', { name: 'Undo' }).tap()
    await expect(toast).toHaveCount(0)
  })

  test('Undo after a swipe', async ({ page, openApp }) => {
    await begin(page, openApp)
    await swipe(
      page,
      page
        .locator('[data-swipe-row]')
        .filter({ has: page.getByRole('group', { name: PUSH_UP, exact: true }) }),
      0.7,
      0.1,
    )
    const toast = page.getByRole('status').filter({ hasText: 'sets confirmed' })
    await expect(toast).toContainText('3 sets confirmed')
    await expectToastPlaced(page, toast)
    await screenshot(page, 'toast-swipe')
  })

  test('Retry after a save that failed', async ({ page, openApp, fake }) => {
    page.on('dialog', (d) => void d.accept())
    await begin(page, openApp)
    await circle(page, 1).tap()
    await page
      .getByRole('button', { name: 'Skip' })
      .tap({ timeout: 1_500 })
      .catch(() => {})
    fake.failNext.set('log_session', 500)
    await page.getByRole('button', { name: 'Done', exact: true }).tap()
    const toast = page
      .getByRole('status')
      .filter({ has: page.getByRole('button', { name: 'Retry' }) })
    await expect(toast).toBeVisible()
    await expectToastPlaced(page, toast)
    await screenshot(page, 'toast-retry')
  })

  test('the countdown stops while the toast is focused', async ({ page, openApp }) => {
    await begin(page, openApp)
    await swipe(
      page,
      page
        .locator('[data-swipe-row]')
        .filter({ has: page.getByRole('group', { name: PUSH_UP, exact: true }) }),
      0.7,
      0.1,
    )
    const toast = page.getByRole('status').filter({ hasText: 'sets confirmed' })
    await expect(toast).toBeVisible()
    await toast.getByRole('button', { name: 'Undo' }).focus()
    await page.waitForTimeout(8_600)
    await expect(toast).toBeVisible()
  })
})
