// The Feedback of an exercise (docs/ux/exercise-options.md): Swap for the rest of the block, Rate, Never again,
// and Settings, Excluded exercises. Every row has a Feedback control (the word on the open row of a workout, the
// speech-bubble icon on every other row, Today and Plan). Every state passes the small-screen checks and is
// photographed to e2e/screenshots/<project>/exercise-options-<state>.png; the taps of the tasks are counted.
import type { Locator, Page } from '@playwright/test'
import type { PersonaName, World } from './support/fixtures.ts'
import { gotItIfShown, startNextWorkout, tab } from './support/flows.ts'
import {
  expectNoClipping,
  expectSmallScreenReady,
  expectTextMin,
  screenshot,
  settle,
} from './support/layout.ts'
import { expect, test } from './support/test.ts'

const BENCH = 'Flat Barbell Bench Press'
const DB_BENCH = 'Flat Dumbbell Bench Press'
const PRESS = 'Standing Barbell Overhead Press'
const SQUAT = 'Barbell Back Squat'
const UNKNOWN = 'Incline Dumbbell Bench Press with Neutral Grip'
const STARTED = 'You have started this exercise. Undo its sets to swap it.'
const NOT_UPDATED = 'You can rate this or leave it out once your next block starts.'
const LONGEST =
  'Single-Arm Half-Kneeling Landmine Press with a Pause at the Bottom and Neutral Grip'

/**
 * What a row with Feedback keeps from its name: the Feedback and How to column (5.5rem, 88 px: two 44 px squares)
 * and the 12 px column gap before it (ExerciseCard.tsx).
 */
const ACTIONS_WITH_GAP_PX = 88 + 12

/** Taps a person makes, counted: the tasks have a tap budget. */
class Taps {
  count = 0
  async tap(target: Locator): Promise<void> {
    await target.scrollIntoViewIfNeeded()
    await target.tap()
    this.count += 1
  }
}

const sheetOf = (page: Page): Locator => page.getByRole('dialog')

/** Every check a state gets: no sideways scroll, 44 px targets, no truncation, nothing clipped, text 12 px or more. */
const ready = async (page: Page, scope?: Locator): Promise<void> => {
  await expectSmallScreenReady(page)
  await expectNoClipping(scope ?? page.locator('body'))
  await expectTextMin(page, 12, scope)
}

/** A picture of the page: `target` is scrolled into view first. */
const shoot = async (page: Page, name: string, target?: Locator): Promise<void> => {
  if (target) await target.scrollIntoViewIfNeeded()
  await settle(page)
  await screenshot(page, `exercise-options-${name}`)
}

type OpenApp = (o?: {
  persona?: PersonaName
  route?: string
  mutate?: (w: World) => void
}) => Promise<void>

const startWorkout = async (
  page: Page,
  openApp: OpenApp,
  persona: PersonaName = 'active',
  mutate?: (w: World) => void,
): Promise<void> => {
  await openApp({ persona, ...(mutate ? { mutate } : {}) })
  await gotItIfShown(page)
  await startNextWorkout(page)
  await expect(page.locator('.animate-pulse')).toHaveCount(0)
  await settle(page)
}

/** The Feedback control of a row: "Feedback" on the open row, the icon on every other one; one name for both. */
const feedbackButton = (page: Page, name: string): Locator =>
  page.getByRole('button', { name: `Feedback: ${name}`, exact: true })

const openFeedback = async (page: Page, name: string, taps = new Taps()): Promise<Locator> => {
  await taps.tap(feedbackButton(page, name))
  const sheet = sheetOf(page)
  await expect(sheet.getByRole('heading', { name, level: 2 })).toBeVisible()
  // The excluded list has been read (the sheet never offers an excluded one).
  await settle(page)
  return sheet
}

const activeKey = (page: Page): Promise<string[]> =>
  page.evaluate(() =>
    Object.keys(localStorage)
      .filter((k) => k.endsWith('::active'))
      .map((k) => `${k}=${localStorage.getItem(k)}`),
  )

test.describe('Exercise Feedback', () => {
  test('swap from the open exercise in two taps; Today and Plan show it; Undo puts the original back', async ({
    page,
    openApp,
    fake,
  }) => {
    await startWorkout(page, openApp)
    const before = await activeKey(page)
    // The open row: "Feedback" sits on the line of the value pill.
    await expect(feedbackButton(page, BENCH)).toHaveText('Feedback')
    await ready(page)
    await shoot(page, 'open-row', feedbackButton(page, BENCH))

    const taps = new Taps()
    const sheet = await openFeedback(page, BENCH, taps)
    await expect(sheet.getByText('Feedback', { exact: true })).toBeVisible()
    const cards = sheet.getByRole('button', { name: /Bench Press|Chest Press|Fly/ })
    await expect(cards).toHaveCount(4)
    await expect(cards.first()).toContainText('Same movement')
    await expect(cards.first()).toContainText('Dumbbells + Flat Bench')
    await expect(cards.first()).toContainText('4 × 6–8')
    await expect(cards.last()).toContainText('Same muscles')
    await expect(sheet.getByText('Closest match')).toHaveCount(0)
    await ready(page, sheet)
    await shoot(page, 'swap-list')
    await shoot(page, 'sheet', sheet.getByRole('button', { name: 'Never again' }))

    await taps.tap(sheet.getByRole('button', { name: new RegExp(`^${DB_BENCH}`) }))
    await expect(sheet).toHaveCount(0)
    expect(taps.count, 'taps to swap the open exercise').toBeLessThanOrEqual(2)
    expect(fake.callsOf('swap_exercise').at(-1)?.args).toEqual({
      block_id: 3,
      day_index: 0,
      slot_index: 0,
      exercise_id: 'flat-dumbbell-bench-press',
    })
    await expect(page.getByText(`Swapped for ${DB_BENCH}`)).toBeVisible()
    const undo = page.getByRole('button', { name: `Undo swap: back to ${BENCH}` })
    await expect(undo).toBeVisible()
    await expect(page.getByText(`Swapped from ${BENCH}`)).toBeVisible()
    // The sets follow the new exercise.
    await expect(
      page.getByRole('button', { name: new RegExp(`^Confirm set 1 of 4 for ${DB_BENCH}`) }),
    ).toBeVisible()
    await ready(page)
    await shoot(page, 'swapped-row', undo)
    // The workout in progress is the same one: same storage key, same `::active` record.
    expect(await activeKey(page)).toEqual(before)

    await tab(page, 'Plan').tap()
    await expect(page.getByText(DB_BENCH).first()).toBeVisible()
    await tab(page, 'Today').tap()

    await undo.tap()
    await expect(page.getByText(`Swapped from ${BENCH}`)).toHaveCount(0)
    await expect(feedbackButton(page, BENCH)).toBeVisible()
    expect(fake.callsOf('unswap_exercise')).toHaveLength(1)
    expect(await activeKey(page)).toEqual(before)
  })

  test('Feedback is one tap from every row: the open row, a closed row of the workout, a row before Start and a Plan row', async ({
    page,
    openApp,
  }) => {
    await openApp()
    await gotItIfShown(page)
    // Before Start: the exercises of the day card, each with the icon.
    await page.getByRole('button', { name: 'Show exercises' }).first().tap()
    await settle(page)
    await expect(feedbackButton(page, BENCH)).toBeVisible()
    await ready(page)
    await shoot(page, 'preview-rows', feedbackButton(page, BENCH))
    let taps = new Taps()
    let sheet = await openFeedback(page, BENCH, taps)
    expect(taps.count, 'Feedback from a row before Start').toBe(1)
    await page.goBack()
    await expect(sheet).toHaveCount(0)

    await startNextWorkout(page)
    await expect(page.locator('.animate-pulse')).toHaveCount(0)
    await settle(page)
    // A closed row of the workout: the icon, beside How to.
    const icon = feedbackButton(page, PRESS)
    await expect(icon).toBeVisible()
    await expect(icon).toHaveText('')
    await ready(page)
    await shoot(page, 'closed-row', icon)
    taps = new Taps()
    sheet = await openFeedback(page, PRESS, taps)
    expect(taps.count, 'Feedback from a closed row').toBe(1)
    await page.goBack()
    await expect(sheet).toHaveCount(0)

    // The open row: the word.
    taps = new Taps()
    sheet = await openFeedback(page, BENCH, taps)
    expect(taps.count, 'Feedback from the open row').toBe(1)
    await page.goBack()
    await expect(sheet).toHaveCount(0)

    // A Plan row.
    await tab(page, 'Plan').tap()
    await page.getByRole('button', { name: /Lower body/ }).tap()
    await settle(page)
    await expect(feedbackButton(page, SQUAT)).toBeVisible()
    await ready(page)
    await shoot(page, 'plan-rows', feedbackButton(page, SQUAT))
    taps = new Taps()
    sheet = await openFeedback(page, SQUAT, taps)
    expect(taps.count, 'Feedback from a Plan row').toBe(1)
    // Nothing on screen calls it Options.
    await expect(page.getByText(/\bOptions\b/)).toHaveCount(0)
    await expect(page.getByRole('button', { name: /Options/ })).toHaveCount(0)
  })

  test('the How to of a Plan row opens Feedback; rating saves on the tap and the chips follow; Hurts leaves it out', async ({
    page,
    openApp,
    fake,
  }) => {
    await openApp({ route: '#/plan' })
    await page.getByRole('button', { name: /Lower body/ }).tap()
    await page.getByRole('button', { name: `How to: ${SQUAT}` }).tap()
    const sheet = sheetOf(page)
    await expect(sheet.getByRole('heading', { name: SQUAT })).toBeVisible()
    const feedback = sheet.getByRole('button', { name: 'Feedback', exact: true })
    await feedback.scrollIntoViewIfNeeded()
    await ready(page, sheet)
    await shoot(page, 'howto')
    await feedback.tap()
    await expect(sheet.getByRole('heading', { name: SQUAT, level: 2 })).toBeVisible()
    await expect(
      sheet.getByRole('heading', { name: 'Swap for the rest of this block' }),
    ).toBeVisible()
    await settle(page)

    const taps = new Taps()
    await taps.tap(sheet.getByRole('button', { name: 'Good' }))
    await expect(sheet.getByText('Saved.')).toBeVisible()
    expect(taps.count, 'taps to rate from the sheet').toBeLessThanOrEqual(2)
    expect(fake.callsOf('rate_exercise').at(-1)?.args).toMatchObject({
      exercise_id: 'barbell-back-squat',
      rating: 1,
    })
    const chips = sheet.getByRole('group', { name: /Anything to add/ })
    await expect(chips.getByRole('button', { name: 'Too easy' })).toBeVisible()
    await ready(page, sheet)
    await shoot(page, 'rating', chips)

    await sheet.getByRole('button', { name: 'Not for me' }).tap()
    await chips.getByRole('button', { name: 'Hurts' }).tap()
    const left = sheet.getByText(`${SQUAT} is left out from your next block.`)
    await expect(left).toBeVisible()
    await expect(sheet.getByRole('button', { name: 'Swap now' })).toBeVisible()
    expect(fake.world.exclusions.map((x) => [x.exercise_id, x.reason])).toEqual([
      ['barbell-back-squat', 'hurts'],
    ])
    await ready(page, sheet)
    await shoot(page, 'hurts', sheet.getByRole('button', { name: 'Swap now' }))
    await sheet.getByRole('button', { name: 'Swap now' }).tap()
    await expect(
      sheet.getByRole('heading', { name: 'Swap for the rest of this block' }),
    ).toBeFocused()
  })

  test('rate a Plan row in two taps: its Feedback icon, then a rating', async ({
    page,
    openApp,
    fake,
  }) => {
    await openApp({ route: '#/plan' })
    await page.getByRole('button', { name: /Lower body/ }).tap()
    const taps = new Taps()
    const sheet = await openFeedback(page, SQUAT, taps)
    await taps.tap(sheet.getByRole('button', { name: 'OK' }))
    await expect(sheet.getByText('Saved.')).toBeVisible()
    expect(taps.count, 'taps to rate from a row').toBe(2)
    expect(fake.callsOf('rate_exercise').at(-1)?.args).toMatchObject({
      exercise_id: 'barbell-back-squat',
      rating: 0,
    })
  })

  test('Never again in two taps from the sheet: an inline confirmation with Swap it now first', async ({
    page,
    openApp,
    fake,
  }) => {
    await startWorkout(page, openApp)
    const sheet = await openFeedback(page, BENCH)
    const taps = new Taps()
    await taps.tap(sheet.getByRole('button', { name: 'Never again' }))
    await expect(sheet.getByText(/will be left out from your next block/)).toBeVisible()
    const swapNow = sheet.getByRole('button', { name: 'Swap it now' })
    await ready(page, sheet)
    await shoot(page, 'never-again', sheet.getByRole('button', { name: 'Cancel' }))
    await taps.tap(swapNow)
    await expect(sheet.getByText(/Left out from your next block/)).toBeVisible()
    expect(taps.count, 'taps to never again from the sheet').toBeLessThanOrEqual(2)
    expect(fake.world.exclusions.map((x) => [x.exercise_id, x.reason])).toEqual([
      ['flat-barbell-bench-press', 'asked'],
    ])
    await expect(
      sheet.getByRole('heading', { name: 'Swap for the rest of this block' }),
    ).toBeFocused()
  })

  test('Swap is off with the reason once a set of the exercise is confirmed', async ({
    page,
    openApp,
  }) => {
    await startWorkout(page, openApp)
    await page.getByRole('button', { name: new RegExp(`^Confirm set 1 of 4 for ${BENCH}`) }).tap()
    await page
      .getByRole('button', { name: 'Skip' })
      .tap({ timeout: 1_500 })
      .catch(() => {})
    const sheet = await openFeedback(page, BENCH)
    await expect(sheet.getByText(STARTED)).toBeVisible()
    for (const card of await sheet.getByRole('button', { name: /Same (movement|muscles)/ }).all())
      await expect(card).toBeDisabled()
    await ready(page, sheet)
    await shoot(page, 'swap-disabled')
  })

  test('a block saved before swap options: alternatives are not ready, Rate and Never again still work', async ({
    page,
    openApp,
  }) => {
    await startWorkout(page, openApp, 'old-block')
    const sheet = await openFeedback(page, BENCH)
    await expect(sheet.getByText("Alternatives aren't ready for this block yet.")).toBeVisible()
    await expect(sheet.getByText(/from your next block\./)).toHaveCount(0)
    await expect(sheet.getByRole('button', { name: 'Good' })).toBeEnabled()
    await expect(sheet.getByRole('button', { name: 'Never again' })).toBeEnabled()
    await ready(page, sheet)
    await shoot(page, 'no-options')
  })

  test('offline: a failed swap changes nothing but a message', async ({ page, openApp, fake }) => {
    await startWorkout(page, openApp)
    const sheet = await openFeedback(page, BENCH)
    fake.offline = true
    await sheet.getByRole('button', { name: new RegExp(`^${DB_BENCH}`) }).tap()
    await expect(sheet.getByRole('alert')).toHaveText('No connection. Nothing changed.')
    await expect(sheet.getByRole('heading', { name: BENCH, level: 2 })).toBeVisible()
    await ready(page, sheet)
    await shoot(page, 'offline')
    fake.offline = false
    await page.goBack()
    await expect(sheet).toHaveCount(0)
    await expect(page.getByText(`Swapped from ${BENCH}`)).toHaveCount(0)
    await expect(feedbackButton(page, BENCH)).toBeVisible()
  })

  test('a block that changed meanwhile: the swap is refused, the plan reloads', async ({
    page,
    openApp,
    fake,
  }) => {
    await startWorkout(page, openApp)
    const sheet = await openFeedback(page, BENCH)
    const schedule = fake.world.schedule
    if (schedule) schedule.block_id = 4
    const reads = fake.requests.filter((r) => r === 'GET /rest/v1/schedules').length
    await sheet.getByRole('button', { name: new RegExp(`^${DB_BENCH}`) }).tap()
    await expect(sheet.getByRole('alert')).toHaveText('Your plan has changed. Loading the new one.')
    await expect
      .poll(() => fake.requests.filter((r) => r === 'GET /rest/v1/schedules').length)
      .toBeGreaterThan(reads)
  })

  test('the longest name keeps its row whole at 360 px: Feedback, How to and the name side by side, closed and open', async ({
    page,
    openApp,
  }) => {
    await page.setViewportSize({ width: 360, height: 740 })
    await startWorkout(page, openApp, 'active', (w) => {
      const ex = w.schedule?.days[0]?.exercises[1]
      if (ex) ex.name = LONGEST
    })
    const row = page.locator('[data-swipe-row]').filter({ hasText: LONGEST })
    const icon = feedbackButton(page, LONGEST)
    await expect(icon).toBeVisible()
    await ready(page, row)
    // The icon's square, How to's hit area and the name never overlap.
    const boxes = await row.evaluate((el) =>
      [...el.querySelectorAll<HTMLElement>('[data-feedback], [data-how-to], [data-head]')].map(
        (b) => {
          const r = b.getBoundingClientRect()
          return { left: r.left, right: r.right, top: r.top, bottom: r.bottom }
        },
      ),
    )
    expect(boxes).toHaveLength(3)
    for (let i = 0; i < boxes.length; i += 1)
      for (let j = i + 1; j < boxes.length; j += 1) {
        const a = boxes[i] as (typeof boxes)[number]
        const b = boxes[j] as (typeof boxes)[number]
        const w = Math.min(a.right, b.right) - Math.max(a.left, b.left)
        const h = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top)
        expect(w > 0.5 && h > 0.5, `boxes ${i} and ${j} overlap`).toBe(false)
      }
    await shoot(page, 'longest-closed', icon)
    await page.locator('[data-head]').filter({ hasText: LONGEST }).tap()
    await expect(feedbackButton(page, LONGEST)).toHaveText('Feedback')
    await ready(page, row)
    await shoot(page, 'longest-open', feedbackButton(page, LONGEST))
  })
})

test.describe('The Feedback icon and How to, side by side', () => {
  for (const width of [360, 375, 390, 412]) {
    test(`at ${width} px a closed row keeps the icon at most 12 px from "How to", both 44 px, the name with the rest`, async ({
      page,
      openApp,
    }) => {
      await page.setViewportSize({ width, height: 800 })
      await startWorkout(page, openApp)
      for (const name of [PRESS, UNKNOWN, 'Plank']) {
        const row = page.locator('[data-swipe-row]').filter({ has: feedbackButton(page, name) })
        await row.scrollIntoViewIfNeeded()
        const m = await row.evaluate((el) => {
          const box = (sel: string) => {
            const r = (el.querySelector(sel) as HTMLElement).getBoundingClientRect()
            return { left: r.left, right: r.right, top: r.top, bottom: r.bottom }
          }
          const groupEl = el.querySelector('[role="group"]') as HTMLElement
          const group = groupEl.getBoundingClientRect()
          return {
            icon: box('[data-feedback] svg'),
            feedback: box('[data-feedback]'),
            howTo: box('[data-how-to]'),
            howToText: box('[data-how-to-text]'),
            head: box('[data-head]'),
            // The card's content edge: its right padding (`px-card-x`) in from its border box.
            contentRight: group.right - Number.parseFloat(getComputedStyle(groupEl).paddingRight),
          }
        })
        const at = `${name} at ${width} px`
        expect(m.howToText.left - m.icon.right, `${at}: visible gap`).toBeLessThanOrEqual(12)
        expect(m.howToText.left - m.icon.right, `${at}: visible gap`).toBeGreaterThan(0)
        for (const b of [m.feedback, m.howTo]) {
          expect(b.right - b.left, `${at}: hit width`).toBeGreaterThanOrEqual(44)
          expect(b.bottom - b.top, `${at}: hit height`).toBeGreaterThanOrEqual(44)
        }
        // Adjacent, not overlapping; the name stops before the icon's square.
        expect(Math.abs(m.howTo.left - m.feedback.right), `${at}: hit areas touch`).toBeLessThan(1)
        expect(m.head.right, `${at}: the name clears the icon`).toBeLessThanOrEqual(
          m.feedback.left + 0.5,
        )
        // "How to" ends at the content edge; the name has all of the row but the actions column and its gap.
        expect(
          Math.abs(m.howToText.right - m.contentRight),
          `${at}: How to at the edge`,
        ).toBeLessThan(1)
        expect(m.contentRight - m.head.right, `${at}: room left for the name`).toBeLessThanOrEqual(
          ACTIONS_WITH_GAP_PX,
        )
      }
      await expectSmallScreenReady(page)
      await shoot(page, `pair-${width}`, feedbackButton(page, PRESS))
    })
  }
})

test.describe('Feedback on a block saved before ids (legacy)', () => {
  test('a schedule saved before block ids: Rate and Never again send the id the name maps to; alternatives are not ready', async ({
    page,
    openApp,
    fake,
  }) => {
    await startWorkout(page, openApp, 'legacy')
    // Every row has Feedback, as on any block.
    await expect(feedbackButton(page, PRESS)).toBeVisible()
    await ready(page)
    await shoot(page, 'legacy-rows', feedbackButton(page, PRESS))
    const sheet = await openFeedback(page, BENCH)
    await expect(sheet.getByText("Alternatives aren't ready for this block yet.")).toBeVisible()
    const good = sheet.getByRole('button', { name: 'Good' })
    await expect(good).toBeEnabled()
    await ready(page, sheet)
    await shoot(page, 'legacy-before')
    await good.tap()
    await expect(sheet.getByText('Saved.')).toBeVisible()
    expect(fake.callsOf('rate_exercise').at(-1)?.args).toMatchObject({
      exercise_id: 'flat-barbell-bench-press',
      rating: 1,
    })
    await sheet.getByRole('button', { name: 'Never again' }).tap()
    await sheet.getByRole('button', { name: 'Leave it out from my next block' }).tap()
    await expect(sheet.getByText(/Left out from your next block/)).toBeVisible()
    expect(fake.world.exclusions.map((x) => x.exercise_id)).toEqual(['flat-barbell-bench-press'])
  })

  test('a name the app does not know: Rate and Never again are off and one line says why', async ({
    page,
    openApp,
    fake,
  }) => {
    await startWorkout(page, openApp, 'legacy')
    const sheet = await openFeedback(page, UNKNOWN)
    await expect(
      sheet.getByText("This exercise isn't in the coach's list, so it can't be rated or left out."),
    ).toBeVisible()
    for (const name of ['Good', 'OK', 'Not for me', 'Never again'])
      await expect(sheet.getByRole('button', { name })).toBeDisabled()
    await ready(page, sheet)
    await shoot(page, 'legacy-unknown')
    expect(fake.callsOf('rate_exercise')).toHaveLength(0)
  })

  test('a server that does not know the exercise yet refuses: a neutral line says when it opens, the choice stays and nothing is saved', async ({
    page,
    openApp,
    fake,
  }) => {
    await startWorkout(page, openApp, 'legacy', (w) => {
      w.blockExercises = []
    })
    const sheet = await openFeedback(page, BENCH)
    await sheet.getByRole('button', { name: 'Good' }).tap()
    await expect(sheet.getByText(NOT_UPDATED)).toBeVisible()
    await expect(sheet.getByText(NOT_UPDATED)).toHaveAttribute('role', 'status')
    await expect(sheet.getByRole('alert')).toHaveCount(0)
    await expect(sheet.getByRole('button', { name: 'Good' })).toHaveAttribute(
      'aria-pressed',
      'true',
    )
    expect(fake.world.feedback).toEqual([])
    await ready(page, sheet)
    await shoot(page, 'legacy-refused')
  })

  test('a schedule saved before block ids that has slots and alternatives: the swap list shows Same movement and Same muscles, and a swap works', async ({
    page,
    openApp,
    fake,
  }) => {
    await startWorkout(page, openApp, 'legacy-enriched')
    const taps = new Taps()
    const sheet = await openFeedback(page, BENCH, taps)
    const cards = sheet.getByRole('button', { name: /Same (movement|muscles)/ })
    await expect(cards).toHaveCount(4)
    await expect(sheet.getByRole('button', { name: /Same movement/ })).toHaveCount(3)
    await expect(sheet.getByRole('button', { name: /Same muscles/ })).toHaveCount(1)
    await ready(page, sheet)
    await shoot(page, 'legacy-after')
    await shoot(page, 'legacy-after-muscles', sheet.getByRole('button', { name: /Same muscles/ }))
    await taps.tap(sheet.getByRole('button', { name: /^Dumbbell Fly/ }))
    await expect(sheet).toHaveCount(0)
    expect(taps.count, 'taps to swap').toBeLessThanOrEqual(2)
    expect(fake.callsOf('swap_exercise').at(-1)?.args).toMatchObject({
      block_id: 3,
      exercise_id: 'dumbbell-fly',
    })
    await expect(page.getByText('Swapped from Flat Barbell Bench Press')).toBeVisible()
  })
})

test.describe('Excluded exercises', () => {
  const openExcluded = async (page: Page): Promise<Locator> => {
    await page.getByRole('button', { name: 'Settings' }).tap()
    const sheet = sheetOf(page)
    await sheet.getByRole('button', { name: 'Excluded exercises' }).tap()
    await expect(sheet.getByRole('heading', { name: 'Excluded exercises' })).toBeVisible()
    return sheet
  }

  test('an empty list says how to leave one out', async ({ page, openApp }) => {
    await openApp()
    const sheet = await openExcluded(page)
    await expect(sheet.getByText(/open its Feedback and choose Never again/)).toBeVisible()
    await ready(page, sheet)
    await screenshot(page, 'excluded-exercises-empty')
  })

  test('lists each by its stored name with Restore', async ({ page, openApp, fake }) => {
    const at = new Date().toISOString()
    await openApp({
      mutate: (w) => {
        w.exclusions = [
          {
            exercise_id: 'old-id',
            exercise_name: 'Cable Crossover',
            reason: 'asked',
            created_at: at,
          },
          {
            exercise_id: 'barbell-back-squat',
            exercise_name: SQUAT,
            reason: 'hurts',
            created_at: at,
          },
        ]
      },
    })
    const sheet = await openExcluded(page)
    await expect(sheet.getByText('Cable Crossover')).toBeVisible()
    await expect(sheet.getByText('You said it hurts')).toBeVisible()
    await ready(page, sheet)
    await screenshot(page, 'excluded-exercises-full')
    await sheet.getByRole('button', { name: `Restore ${SQUAT}` }).tap()
    await expect(sheet.getByText(`${SQUAT} can come back from your next block.`)).toBeVisible()
    await expect(sheet.getByRole('button', { name: `Restore ${SQUAT}` })).toHaveCount(0)
    expect(fake.world.exclusions.map((x) => x.exercise_id)).toEqual(['old-id'])
  })
})
