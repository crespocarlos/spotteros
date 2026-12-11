import type { Locator, Page } from '@playwright/test'
import { LONG_DAY, type World } from './support/fixtures.ts'
import { dayCard, gotItIfShown, startNextWorkout, swipe, tab } from './support/flows.ts'
import {
  expectNoClipping,
  expectNoHorizontalOverflow,
  expectNoTruncation,
  expectSmallScreenReady,
  expectTapTargets,
  expectTextMin,
  screenshot,
  settle,
} from './support/layout.ts'
import { expect, test } from './support/test.ts'

const TITLE = 'Upper body push'
const BENCH = 'Flat Barbell Bench Press'

/** An exercise card, by its name: the group inside the swipe row. */
const exerciseCard = (page: Page, name: string): Locator =>
  page.getByRole('group', { name, exact: true })
const isDone = async (page: Page, name: string): Promise<boolean> =>
  (await exerciseCard(page, name).getAttribute('data-done')) === 'true'

test.describe('Today', () => {
  test.beforeEach(async ({ page, openApp }) => {
    await openApp()
    await expect(dayCard(page, TITLE)).toBeVisible()
  })

  test('the hero card says what is next, how long it takes and offers Start', async ({ page }) => {
    await expect(page.getByText('Next up')).toBeVisible()
    await expect(page.getByText(/5 exercises · about \d+ min/)).toBeVisible()
    await expect(page.getByRole('button', { name: 'Start', exact: true }).first()).toBeVisible()
    // The new-block card and the first hero card share the screen.
    await expectSmallScreenReady(page)
    await expectTextMin(page, 12)
    await screenshot(page, 'today-new-block')
    await gotItIfShown(page)
    await expectSmallScreenReady(page)
    await screenshot(page, 'today-hero')
  })

  test('the other workouts follow as compact rows', async ({ page }) => {
    await gotItIfShown(page)
    for (const other of ['Lower body', 'Upper body pull', LONG_DAY]) {
      await expect(page.getByText(other, { exact: true }).first()).toBeVisible()
    }
    await expectSmallScreenReady(page)
    await screenshot(page, 'today-rows', { fullPage: true })
  })

  test('Start changes the card in place: it does not move or resize', async ({ page }) => {
    await gotItIfShown(page)
    const title = dayCard(page, TITLE)
    const before = await title.boundingBox()
    await startNextWorkout(page)
    await settle(page)
    const after = await title.boundingBox()
    expect(before && after).toBeTruthy()
    expect(Math.abs((after?.x ?? 0) - (before?.x ?? 0)), 'x').toBeLessThanOrEqual(1)
    expect(Math.abs((after?.y ?? 0) - (before?.y ?? 0)), 'y').toBeLessThanOrEqual(1)
    expect(Math.abs((after?.width ?? 0) - (before?.width ?? 0)), 'width').toBeLessThanOrEqual(1)
    await expect(page.getByRole('button', { name: 'Start', exact: true })).toHaveCount(0)
    await expectNoHorizontalOverflow(page)
    await screenshot(page, 'today-started')
  })

  test('Show exercises lists every exercise with its sets, reps and a How to', async ({ page }) => {
    await gotItIfShown(page)
    await page.getByRole('button', { name: 'Show exercises' }).click()
    for (const name of [
      'Flat Barbell Bench Press',
      'Standing Barbell Overhead Press',
      'Incline Dumbbell Bench Press with Neutral Grip',
      'Push-up',
      'Plank',
    ]) {
      await expect(page.getByRole('button', { name: `How to: ${name}` })).toBeVisible()
    }
    await expect(page.getByText('4 × 6–8')).toBeVisible()
    await expect(page.getByText('3 × 30 s')).toBeVisible()
    await expectNoClipping(page.getByRole('main'))
    await expectSmallScreenReady(page)
    await screenshot(page, 'today-preview', { fullPage: true })
  })

  test('tapping the set circles confirms sets, starts the rest and completes the exercise', async ({
    page,
    fake,
  }) => {
    await gotItIfShown(page)
    await startNextWorkout(page)
    const circle = (n: number) =>
      page.getByRole('button', { name: new RegExp(`set ${n} of 4 for Flat Barbell Bench Press`) })
    await circle(1).tap()
    await expect(
      page.getByRole('button', { name: 'Undo set 1 for Flat Barbell Bench Press' }),
    ).toHaveAttribute('aria-pressed', 'true')

    // The rest bar appears, counts from the exercise's rest and is readable and tappable.
    const rest = page.getByRole('timer')
    await expect(rest).toBeVisible()
    await expect(rest).toContainText('Rest')
    await expect(rest).toContainText(/[12]:\d\d/)
    await expectTextMin(page, 12, rest)
    await expectTapTargets(page, rest)
    const box = await rest.boundingBox()
    const viewport = page.viewportSize()
    expect(box && viewport && box.x >= 0 && box.x + box.width <= viewport.width).toBe(true)
    await screenshot(page, 'today-rest-bar')
    await page.getByRole('button', { name: '+15 s' }).tap()
    await page.getByRole('button', { name: 'Skip' }).tap()
    await expect(rest).toHaveCount(0)

    for (const n of [2, 3, 4]) await circle(n).tap()
    await expect.poll(() => isDone(page, BENCH)).toBe(true)
    await expect(page.getByText('1/5')).toBeVisible()
    await expectNoHorizontalOverflow(page)
    // Nothing was sent yet: sets are kept on the device until Done.
    expect(fake.callsOf('log_session')).toHaveLength(0)
  })

  test('the value pill shows the load and reps the next set will use and opens the editor sheet', async ({
    page,
  }) => {
    await gotItIfShown(page)
    await startNextWorkout(page)
    const pill = page.getByRole('button', { name: /Weight and reps for Flat Barbell Bench Press/ })
    await expect(pill).toBeVisible()
    await expect(pill).toContainText(/\d+(\.\d)? kg × 8/)
    await pill.scrollIntoViewIfNeeded()
    await expectNoClipping(pill)
    await expectNoTruncation(page)
    await pill.tap()
    const sheet = page.getByRole('dialog')
    await expect(sheet.getByRole('textbox', { name: `Reps for ${BENCH}` })).toBeVisible()
    await expect(sheet.getByText(/Last time/)).toBeVisible()
    await expectNoHorizontalOverflow(page)
    await screenshot(page, 'today-editor-sheet')
    await sheet.getByRole('button', { name: 'Done' }).tap()
    await expect(sheet).toHaveCount(0)
  })

  test('swiping a row from right to left completes it, left to right undoes it', async ({
    page,
  }) => {
    await gotItIfShown(page)
    await startNextWorkout(page)
    const row = page.locator('[data-swipe-row]').filter({ has: exerciseCard(page, 'Push-up') })
    await expect(row).toHaveCount(1)
    await swipe(page, row, 0.6, 0.1)
    await expect.poll(() => isDone(page, 'Push-up')).toBe(true)
    await swipe(page, row, 0.1, 0.8)
    await expect.poll(() => isDone(page, 'Push-up')).toBe(false)
  })

  test('Done saves the workout once and asks how it felt', async ({ page, fake }) => {
    await gotItIfShown(page)
    await startNextWorkout(page)
    // One set of the bench press by hand, then every exercise by a swipe (it confirms the sets left).
    await page.getByRole('button', { name: /set 1 of 4 for Flat Barbell Bench Press/ }).tap()
    await page.getByRole('button', { name: 'Skip' }).tap()
    for (const name of [
      BENCH,
      'Standing Barbell Overhead Press',
      'Incline Dumbbell Bench Press with Neutral Grip',
      'Push-up',
      'Plank',
    ]) {
      const row = page.locator('[data-swipe-row]').filter({ has: exerciseCard(page, name) })
      await swipe(page, row, 0.7, 0.1)
      await expect.poll(() => isDone(page, name)).toBe(true)
      await page
        .getByRole('button', { name: 'Skip' })
        .tap({ timeout: 2_000 })
        .catch(() => {})
    }
    await expect(page.getByText('5/5')).toBeVisible()
    await page.getByRole('button', { name: 'Done', exact: true }).tap()

    await expect.poll(() => fake.callsOf('log_session').length).toBe(1)
    const payload = fake.callsOf('log_session')[0]?.args.payload as Record<string, unknown>
    expect(payload).toMatchObject({ workout: 'Workout 3', day: TITLE, block_id: 3 })
    expect(payload.client_id).toMatch(/^[0-9a-f-]{36}$/)
    expect(payload.exercises_done).toHaveLength(5)
    // Every set of every exercise, with the numbers the pill showed (set_index counts from 1).
    const sets = payload.sets as { exercise_key: string; set_index: number; reps: number }[]
    expect(sets).toHaveLength(16)
    expect(
      sets.filter((x) => x.exercise_key === 'flat-barbell-bench-press').map((x) => x.set_index),
    ).toEqual([1, 2, 3, 4])
    expect(sets[0]).toMatchObject({
      exercise_key: 'flat-barbell-bench-press',
      set_index: 1,
      reps: 8,
    })

    const sheet = page.getByRole('dialog')
    await expect(sheet.getByText('How was that workout?')).toBeVisible()
    await expectSmallScreenReady(page)
    await expectTextMin(page, 12, sheet)
    await screenshot(page, 'today-effort-sheet')
    await sheet.getByRole('button', { name: /Hard/ }).tap()
    await expect.poll(() => fake.world.sessions.at(-1)?.effort).toBe(4)
    await expect(sheet).toHaveCount(0)
    // The next day is now the one in focus, and nothing is in progress.
    await expect(page.getByText('Workout in progress')).toHaveCount(0)
    await expect(dayCard(page, 'Lower body')).toBeVisible()
    await screenshot(page, 'today-after-done')
  })

  test('a reload in the middle of a workout keeps it, with its sets', async ({ page }) => {
    await gotItIfShown(page)
    await startNextWorkout(page)
    await page.getByRole('button', { name: /set 1 of 4 for Flat Barbell Bench Press/ }).tap()
    await swipe(
      page,
      page.locator('[data-swipe-row]').filter({ has: exerciseCard(page, 'Push-up') }),
      0.7,
      0.1,
    )
    await expect.poll(() => isDone(page, 'Push-up')).toBe(true)
    await page.reload()
    await expect(page.getByText('Workout in progress')).toBeVisible()
    await expect(
      page.getByRole('button', { name: 'Undo set 1 for Flat Barbell Bench Press' }),
    ).toHaveAttribute('aria-pressed', 'true')
    await expect.poll(() => isDone(page, 'Push-up')).toBe(true)
    await expectNoHorizontalOverflow(page)
    await screenshot(page, 'today-after-reload')
  })

  test('the tab bar moves between Today, Plan and Progress without a new history step', async ({
    page,
  }) => {
    await tab(page, 'Plan').tap()
    await expect(page).toHaveURL(/#\/plan$/)
    await tab(page, 'Progress').tap()
    await expect(page).toHaveURL(/#\/progress$/)
    await tab(page, 'Today').tap()
    await expect(page).toHaveURL(/#\/today$/)
    await expectTapTargets(page, page.getByRole('navigation', { name: 'Main' }))
  })
})

// A heavy lift and a 320 px screen (an iPhone SE of the first generation, the narrowest phone still in use).
// 10–12 reps and last time 142.5 × 11: the suggested weight stays and aims for 12, the widest pill.
const heavy = (w: World) => {
  for (const day of w.schedule?.days ?? []) {
    for (const e of day.exercises) {
      if (e.id === 'flat-barbell-bench-press') {
        e.rep_min = 10
        e.rep_max = 12
        e.prescription = `${e.sets} / 10 to 12`
      }
    }
  }
  for (const s of w.sets) {
    if (s.exercise_key === 'flat-barbell-bench-press' && s.session_id > 40) {
      s.weight_kg = 142.5
      s.reps = 11
    }
  }
}

test.describe('Today at 320 px', () => {
  test.beforeEach(async ({ page, openApp }) => {
    await openApp({ mutate: heavy })
    await page.setViewportSize({ width: 320, height: 640 })
    await page.reload()
    await expect(dayCard(page, TITLE)).toBeVisible()
    await gotItIfShown(page)
    await startNextWorkout(page)
  })

  test('the workout card has no horizontal overflow and every control is 44 px', async ({
    page,
  }) => {
    await expectNoHorizontalOverflow(page)
    await expectTapTargets(page)
    await expectTextMin(page, 12)
    await screenshot(page, 'today-320')
  })

  // Both of these were owner bugs of the old card and failed on purpose until the card was redesigned.
  test('the value pill holds a heavy load: 142.5 kg × 12 fits in its box', async ({ page }) => {
    const pill = page.getByRole('button', { name: /Weight and reps for Flat Barbell Bench Press/ })
    await pill.scrollIntoViewIfNeeded()
    await expect(pill).toContainText('142.5 kg × 12')
    await expectNoClipping(pill)
    await expectNoClipping(exerciseCard(page, BENCH))
    await expectNoTruncation(page)
  })

  test('the exercise card is calm: a closed one has three controls, the open one its circles and the pill', async ({
    page,
  }) => {
    const buttons = (name: string) => exerciseCard(page, name).locator('button:visible')
    // Collapsed: the row that opens it, the Feedback icon and "How to".
    for (const name of [
      'Standing Barbell Overhead Press',
      'Incline Dumbbell Bench Press with Neutral Grip',
      'Push-up',
      'Plank',
    ]) {
      expect(await buttons(name).count(), name).toBeLessThanOrEqual(3)
    }
    // Open: the row, "How to", one circle per set, the pill and "Feedback" (docs/ux/exercise-options.md).
    expect(await buttons(BENCH).count()).toBeLessThanOrEqual(4 + 4)
    // The old card had seven or more controls on every exercise (35 for these five).
    const all = await page.locator('[data-swipe-row] button:visible').count()
    expect(all).toBeLessThanOrEqual(20)
  })
})
