// The one sheet, driven the way a person drives it (docs/e2e.md, "Sheets"): Feedback and How to on several rows of
// Today (before Start and during a workout) and Plan, each closed in turn by its Close button, the backdrop, system
// Back, a drag down and a close request (what Android's back gesture does to an open dialog: the browser closes it
// itself, with no history step), quickly one after another, and Feedback from inside How to. After every step:
// exactly one dialog with the right title, or none; the page's history depth and route where they were (one entry
// per open sheet, none left behind); the workout's own entry untouched.
import type { Locator, Page } from '@playwright/test'
import { gotItIfShown, startNextWorkout, tab } from './support/flows.ts'
import { settle } from './support/layout.ts'
import { expect, test } from './support/test.ts'

const TODAY_ROWS = [
  'Flat Barbell Bench Press',
  'Standing Barbell Overhead Press',
  'Incline Dumbbell Bench Press with Neutral Grip',
  'Push-up',
  'Plank',
]
const PLAN_ROWS = ['Barbell Back Squat', 'Barbell Romanian Deadlift', 'Leg Press Calf Raise']

type Close = 'button' | 'backdrop' | 'back' | 'drag' | 'request'
const CLOSES: readonly Close[] = ['request', 'button', 'backdrop', 'back', 'drag']

interface NavState {
  open: number
  title: string | null
  depth: number | null
  hash: string
}

const navState = (page: Page): Promise<NavState> =>
  page.evaluate(() => ({
    open: document.querySelectorAll('dialog[open]').length,
    title: document.querySelector('dialog[open] h2')?.textContent ?? null,
    depth: (history.state as { navDepth?: number } | null)?.navDepth ?? null,
    hash: location.hash,
  }))

const openDialog = (page: Page): Locator => page.locator('dialog[open]')

/** A finger dragging the handle down past the threshold (Playwright has no touch drag). */
const dragDown = (page: Page): Promise<void> =>
  openDialog(page)
    .locator('.sheet-panel')
    .evaluate(async (panel) => {
      const handle = panel.firstElementChild as HTMLElement
      const box = handle.getBoundingClientRect()
      const x = box.left + box.width / 2
      const y0 = box.top + box.height / 2
      const send = (type: string, y: number): void => {
        handle.dispatchEvent(
          new PointerEvent(type, {
            pointerId: 9,
            pointerType: 'touch',
            isPrimary: true,
            bubbles: true,
            cancelable: true,
            clientX: x,
            clientY: y,
            button: 0,
            buttons: type === 'pointerup' ? 0 : 1,
          }),
        )
      }
      send('pointerdown', y0)
      for (let i = 1; i <= 10; i += 1) {
        send('pointermove', y0 + i * 40)
        await new Promise((r) => setTimeout(r, 16))
      }
      send('pointerup', y0 + 400)
    })

/**
 * Wait until the open sheet has finished opening: no transition running on the dialog or its panel (the fade and
 * the slide), and the panel in the same place over two frames.
 */
const panelSettled = async (page: Page): Promise<void> => {
  await expect
    .poll(
      () =>
        openDialog(page)
          .locator('.sheet-panel')
          .evaluate(async (panel) => {
            const dialog = panel.closest('dialog') as HTMLDialogElement
            const moving = [...dialog.getAnimations(), ...panel.getAnimations()].some(
              (a) => a.playState === 'running',
            )
            if (moving) return false
            const top = panel.getBoundingClientRect().top
            await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))
            return panel.getBoundingClientRect().top === top
          }),
      { message: 'the sheet settles', timeout: 4_000 },
    )
    .toBe(true)
}

/** Close the open sheet by `how`; returns the method used (Feedback has no Close button: the backdrop then). */
const close = async (page: Page, how: Close): Promise<Close> => {
  const button = openDialog(page).getByRole('button', { name: 'Close', exact: true })
  if (how === 'button' && (await button.count()) > 0) {
    await button.scrollIntoViewIfNeeded()
    await button.tap()
  } else if (how === 'button' || how === 'backdrop') {
    how = 'backdrop'
    // One tap on the backdrop once the sheet has finished opening: a tap that does not close it fails the step.
    await panelSettled(page)
    await page.touchscreen.tap(8, 8)
  } else if (how === 'back') {
    await page.goBack()
  } else if (how === 'drag') {
    await dragDown(page)
  } else {
    await page.evaluate(() => {
      const dialog = document.querySelector('dialog[open]') as
        | (HTMLDialogElement & { requestClose?: () => void })
        | null
      if (!dialog) return
      // `requestClose` is the close watcher's path; where it is missing, the browser's own close.
      if (typeof dialog.requestClose === 'function') dialog.requestClose()
      else dialog.close()
    })
  }
  return how
}

/** After a step: one dialog titled `title` one entry above `base`, or no dialog at `base`; the route kept. */
const expectState = async (
  page: Page,
  step: string,
  base: { depth: number; hash: string },
  title: string | null,
): Promise<void> => {
  await expect
    .poll(
      async () => {
        const s = await navState(page)
        return {
          open: s.open,
          title: title === null ? null : s.title,
          depth: s.depth,
          hash: s.hash,
        }
      },
      { message: step, timeout: 4_000 },
    )
    .toEqual({
      open: title === null ? 0 : 1,
      title,
      depth: title === null ? base.depth : base.depth + 1,
      hash: base.hash,
    })
}

const rowButton = (page: Page, kind: 'How to' | 'Feedback', name: string): Locator =>
  page.getByRole('button', { name: `${kind}: ${name}`, exact: true })

/**
 * Open How to and Feedback on every row, `rounds` times, closing each by the next method in turn; every third How
 * to goes on to its Feedback first. `pause` is the time a person leaves between taps (0: as fast as Playwright).
 */
const walk = async (
  page: Page,
  rows: readonly string[],
  rounds: number,
  pause: number,
): Promise<void> => {
  const s = await navState(page)
  const base = { depth: s.depth ?? 0, hash: s.hash }
  let n = 0
  for (let round = 0; round < rounds; round += 1)
    for (const name of rows)
      for (const kind of ['How to', 'Feedback'] as const) {
        const how = CLOSES[n % CLOSES.length] as Close
        n += 1
        const button = rowButton(page, kind, name)
        await button.scrollIntoViewIfNeeded()
        await button.tap()
        await expectState(page, `${n}: ${kind} on ${name}`, base, name)
        if (kind === 'How to' && n % 3 === 0) {
          const feedback = openDialog(page).getByRole('button', { name: 'Feedback', exact: true })
          await feedback.scrollIntoViewIfNeeded()
          await feedback.tap()
          await expect(
            openDialog(page).getByRole('heading', { name: 'Swap for the rest of this block' }),
          ).toBeVisible()
          await expectState(page, `${n}: Feedback from How to on ${name}`, base, name)
        }
        if (pause) await page.waitForTimeout(pause)
        const used = await close(page, how)
        await expectState(page, `${n}: closed by ${used} after ${kind} on ${name}`, base, null)
        if (pause) await page.waitForTimeout(pause)
      }
  // After all that, one more of each opens the right sheet, and Back closes it where the page was.
  for (const name of [rows[rows.length - 1], rows[0]] as string[])
    for (const kind of ['Feedback', 'How to'] as const) {
      await rowButton(page, kind, name).scrollIntoViewIfNeeded()
      await rowButton(page, kind, name).tap()
      await expectState(page, `final ${kind} on ${name}`, base, name)
      await page.goBack()
      await expectState(page, `final Back after ${kind} on ${name}`, base, null)
    }
}

const activeRecord = (page: Page): Promise<string[]> =>
  page.evaluate(() =>
    Object.keys(localStorage)
      .filter((k) => k.endsWith('::active'))
      .map((k) => `${k}=${localStorage.getItem(k)}`),
  )

const startWorkout = async (page: Page): Promise<void> => {
  await gotItIfShown(page)
  await startNextWorkout(page)
  await expect(page.locator('.animate-pulse')).toHaveCount(0)
  await settle(page)
}

// Reduced motion is the suite's default; a phone animates its sheets, so both run.
for (const motion of ['reduce', 'no-preference'] as const) {
  test.describe(`Sheets, motion ${motion}`, () => {
    test.use({ reducedMotion: motion })

    test('during a workout: Feedback and How to on every row, every way of closing, at a person’s pace', async ({
      page,
      openApp,
    }) => {
      await openApp()
      await startWorkout(page)
      const before = await activeRecord(page)
      expect((await navState(page)).depth, 'the workout owns one entry above the page').toBe(1)
      await walk(page, TODAY_ROWS, 2, 200)
      // The workout's entry and record are untouched, and it is still on screen.
      expect((await navState(page)).depth).toBe(1)
      expect(await activeRecord(page)).toEqual(before)
      await expect(page.getByText('Workout in progress')).toBeVisible()
    })

    test('during a workout, as fast as the taps go', async ({ page, openApp }) => {
      await openApp()
      await startWorkout(page)
      const before = await activeRecord(page)
      await walk(page, TODAY_ROWS, 2, 0)
      expect((await navState(page)).depth).toBe(1)
      expect(await activeRecord(page)).toEqual(before)
    })

    test('Today before Start, then the Plan tab', async ({ page, openApp }) => {
      await openApp()
      await gotItIfShown(page)
      await page.getByRole('button', { name: 'Show exercises' }).first().tap()
      await settle(page)
      await walk(page, TODAY_ROWS.slice(0, 3), 1, 0)
      await tab(page, 'Plan').tap()
      await page.getByRole('button', { name: /Lower body/ }).tap()
      await settle(page)
      await walk(page, PLAN_ROWS, 2, 0)
      await expect(page).toHaveURL(/#\/plan$/)
    })
  })
}
