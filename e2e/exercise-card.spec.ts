// The exercise card of a workout in progress (docs/ux/card-variants.md): focus mode, the value pill and its editor sheet,
// the swipe and its Undo, and the strict grid of its rows. Layout assertions read the rendered page; pictures go to
// e2e/screenshots/<project>/exercise-card-<state>.png and alignment numbers to e2e/screenshots/card-metrics/<project>.json.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import type { Locator, Page } from '@playwright/test'
import type { World } from './support/fixtures.ts'
import { dayCard, gotItIfShown, startNextWorkout, swipe } from './support/flows.ts'
import {
  expectNoClipping,
  expectNoHorizontalOverflow,
  expectNoTruncation,
  expectTapTargets,
  expectTextMin,
  settle,
} from './support/layout.ts'
import { expect, test } from './support/test.ts'

const TITLE = 'Upper body push'
const BENCH = 'Flat Barbell Bench Press'
const PRESS = 'Standing Barbell Overhead Press'
const PUSH_UP = 'Push-up'
const PLANK = 'Plank'
/** The longest name in the exercise bank (53 characters). */
const LONGEST = 'Unilateral Tricep Pushdown High Pulley (Neutral Grip)'
const WIDTHS = [320, 360, 375, 390, 412]
/** The three ways an exercise is logged, by their place in the day: weight and reps, bodyweight, a hold. */
const KINDS = [
  { kind: 'weight_reps', index: 0 },
  { kind: 'reps', index: 3 },
  { kind: 'time', index: 4 },
] as const

const escapeRe = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
const projectName = (): string => test.info().project.name

const openToday = async (
  page: Page,
  openApp: (o?: { mutate?: (w: World) => void }) => Promise<void>,
  mutate?: (w: World) => void,
): Promise<void> => {
  await openApp(mutate ? { mutate } : {})
  await expect(dayCard(page, TITLE)).toBeVisible()
  await gotItIfShown(page)
}

const start = async (page: Page): Promise<void> => {
  await startNextWorkout(page)
  await expect(page.locator('.animate-pulse')).toHaveCount(0)
  await settle(page)
}

const group = (page: Page, name: string): Locator => page.getByRole('group', { name, exact: true })
const swipeRow = (page: Page, name: string): Locator =>
  page.locator('[data-swipe-row]').filter({ has: group(page, name) })
const header = (page: Page, name: string): Locator => group(page, name).locator('button[data-head]')
const circle = (page: Page, name: string, n: number): Locator =>
  page.getByRole('button', {
    name: new RegExp(
      `^(Confirm set ${n} of \\d+ for|Set ${n} of \\d+ for|Undo set ${n} for) ${escapeRe(name)}(:|,| and|$)`,
    ),
  })
const pillOf = (page: Page, name: string): Locator =>
  page.getByRole('button', { name: new RegExp(`^Weight and reps for ${escapeRe(name)}`) })
const workoutCard = (page: Page): Locator => page.locator('[data-transition-name="workout-card"]')
const isDone = async (page: Page, name: string): Promise<boolean> =>
  (await group(page, name).getAttribute('data-done')) === 'true'
const isOpen = async (page: Page, name: string): Promise<boolean> =>
  (await header(page, name).getAttribute('aria-expanded')) === 'true'
const setPressed = async (page: Page, name: string, n: number): Promise<boolean> =>
  (await circle(page, name, n).getAttribute('aria-pressed')) === 'true'

const skipRest = async (page: Page): Promise<void> => {
  await page
    .getByRole('button', { name: 'Skip' })
    .tap({ timeout: 1_500 })
    .catch(() => {})
}

const tapSets = async (page: Page, name: string, from: number, to: number): Promise<void> => {
  for (let n = from; n <= to; n += 1) {
    await circle(page, name, n).scrollIntoViewIfNeeded()
    await circle(page, name, n).tap()
    await skipRest(page)
  }
}

const renameExercise = (index: number, name: string) => (w: World) => {
  const exercise = w.schedule?.days[0]?.exercises[index]
  if (exercise) exercise.name = name
}

// The widest pill: 10–12 reps and last time 142.5 × 11, so the suggested weight stays and aims for 12.
const heavy = (w: World): void => {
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

const eightExercises = (w: World): void => {
  const days = w.schedule?.days
  const first = days?.[0]
  if (!days || !first) return
  first.exercises = days.flatMap((d) => d.exercises).slice(0, 8)
}

/** A picture of an element (the fixed bars hidden, so they are not drawn over it) in the project's screenshot folder. */
const shot = async (page: Page, target: Locator | null, state: string): Promise<void> => {
  await settle(page)
  const path = `e2e/screenshots/${projectName()}/exercise-card-${state}.png`
  await page.evaluate(() => {
    for (const el of document.querySelectorAll<HTMLElement>(
      'nav, [role="timer"], [role="status"]',
    )) {
      if (getComputedStyle(el).position === 'fixed') {
        el.dataset.prevVis = el.style.visibility
        el.style.visibility = 'hidden'
      }
    }
  })
  if (target) await target.screenshot({ path })
  else await page.screenshot({ path })
  await page.evaluate(() => {
    for (const el of document.querySelectorAll<HTMLElement>('[data-prev-vis]')) {
      el.style.visibility = el.dataset.prevVis ?? ''
      delete el.dataset.prevVis
    }
  })
}

const writeMetrics = (patch: Record<string, unknown>): void => {
  const dir = 'e2e/screenshots/card-metrics'
  mkdirSync(dir, { recursive: true })
  const file = `${dir}/${projectName()}.json`
  let current: Record<string, unknown> = {}
  try {
    current = JSON.parse(readFileSync(file, 'utf8')) as Record<string, unknown>
  } catch {
    // first write
  }
  writeFileSync(file, JSON.stringify({ ...current, ...patch }, null, 2))
}

interface GridMetrics {
  titleLines: number
  titleLeft: number
  metaLeft: number
  circlesLeft: number | null
  howToTextRight: number
  contentRight: number
  titleRight: number
  howToTextLeft: number
  titleBaseline: number
  howToBaseline: number
  metaGap: number
  topPad: number
  bottomPad: number
  rowScrollOverflow: number
  titleScrollOverflow: number
  overlaps: string[]
}

/** Measure the grid of one card in the page: the left edges, the baselines, the padding and the hit areas. */
const measureGrid = (page: Page, name: string): Promise<GridMetrics> =>
  page.evaluate((cardName) => {
    const groupEl = [...document.querySelectorAll<HTMLElement>('[role="group"]')].find(
      (el) => el.getAttribute('aria-label') === cardName,
    )
    if (!groupEl) throw new Error(`no card named ${cardName}`)
    const row = groupEl.closest<HTMLElement>('[data-swipe-row]') as HTMLElement
    const title = groupEl.querySelector<HTMLElement>('[data-title]') as HTMLElement
    const meta = groupEl.querySelector<HTMLElement>('[data-meta]') as HTMLElement
    const howText = groupEl.querySelector<HTMLElement>('[data-how-to-text]') as HTMLElement
    const baseline = (el: HTMLElement): number => {
      // A zero-size inline box at the start of the text sits on the first line's baseline.
      const probe = document.createElement('span')
      probe.style.cssText = 'display:inline-block;width:0;height:0;'
      el.insertBefore(probe, el.firstChild)
      const y = probe.getBoundingClientRect().bottom
      probe.remove()
      return y
    }
    const groupRect = groupEl.getBoundingClientRect()
    const rowRect = row.getBoundingClientRect()
    const titleRect = title.getBoundingClientRect()
    const metaFirst = (meta.firstElementChild ?? meta) as HTMLElement
    const first = groupEl.querySelector<HTMLElement>(
      '[aria-label^="Confirm set 1"], [aria-label^="Undo set 1"]',
    )
    const drawn = first?.firstElementChild as HTMLElement | null | undefined
    const visible = (el: Element): boolean => {
      if (el.closest('[inert], [aria-hidden="true"], .sr-only')) return false
      const r = el.getBoundingClientRect()
      return r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== 'hidden'
    }
    let lastBottom = 0
    for (const el of groupEl.querySelectorAll('*')) {
      if (visible(el)) lastBottom = Math.max(lastBottom, el.getBoundingClientRect().bottom)
    }
    const buttons = [...groupEl.querySelectorAll<HTMLElement>('button')].filter(visible)
    const overlaps: string[] = []
    for (let i = 0; i < buttons.length; i += 1) {
      for (let j = i + 1; j < buttons.length; j += 1) {
        const a = (buttons[i] as HTMLElement).getBoundingClientRect()
        const b = (buttons[j] as HTMLElement).getBoundingClientRect()
        const w = Math.min(a.right, b.right) - Math.max(a.left, b.left)
        const h = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top)
        if (w > 0.5 && h > 0.5) {
          overlaps.push(
            `${(buttons[i] as HTMLElement).getAttribute('aria-label') ?? buttons[i]?.textContent} x ${(buttons[j] as HTMLElement).getAttribute('aria-label') ?? buttons[j]?.textContent}`,
          )
        }
      }
    }
    const lineHeight = Number.parseFloat(getComputedStyle(title).lineHeight)
    const howRect = howText.getBoundingClientRect()
    return {
      titleLines: Math.round(titleRect.height / lineHeight),
      titleLeft: titleRect.left,
      metaLeft: metaFirst.getBoundingClientRect().left,
      circlesLeft: drawn ? drawn.getBoundingClientRect().left : null,
      howToTextRight: howRect.right,
      contentRight: groupRect.right - 16,
      titleRight: titleRect.right,
      howToTextLeft: howRect.left,
      titleBaseline: baseline(title),
      howToBaseline: baseline(howText),
      metaGap: meta.getBoundingClientRect().top - titleRect.bottom,
      topPad: titleRect.top - groupRect.top,
      bottomPad: rowRect.bottom - 1 - lastBottom,
      rowScrollOverflow: Math.max(
        row.scrollHeight - row.clientHeight,
        groupEl.scrollHeight - groupEl.clientHeight,
      ),
      titleScrollOverflow: title.scrollHeight - title.clientHeight,
      overlaps,
    }
  }, name)

/** The strict grid: the numbers the owner asked for, read from the page. */
const expectGrid = async (page: Page, name: string, label: string): Promise<GridMetrics> => {
  const m = await measureGrid(page, name)
  const at = `${label} at ${page.viewportSize()?.width}px`
  expect(
    Math.abs(m.titleLeft - m.metaLeft),
    `${at}: title and meta left edges`,
  ).toBeLessThanOrEqual(1)
  if (m.circlesLeft !== null) {
    expect(
      Math.abs(m.titleLeft - m.circlesLeft),
      `${at}: title and circles left edges`,
    ).toBeLessThanOrEqual(1)
  }
  expect(
    Math.abs(m.titleBaseline - m.howToBaseline),
    `${at}: How to baseline vs the title's first line`,
  ).toBeLessThanOrEqual(2)
  expect(
    Math.abs(m.howToTextRight - m.contentRight),
    `${at}: How to at the right content edge`,
  ).toBeLessThanOrEqual(1)
  expect(m.titleRight, `${at}: the title stops before How to`).toBeLessThanOrEqual(m.howToTextLeft)
  expect(
    Math.abs(m.metaGap - 4),
    `${at}: 4 px between the title and the meta line`,
  ).toBeLessThanOrEqual(1)
  expect(Math.abs(m.topPad - 12), `${at}: 12 px above the title`).toBeLessThanOrEqual(1)
  expect(m.bottomPad, `${at}: at least 12 px below the last line`).toBeGreaterThanOrEqual(11.5)
  expect(m.rowScrollOverflow, `${at}: nothing is clipped vertically`).toBeLessThanOrEqual(1)
  expect(m.titleScrollOverflow, `${at}: the title is not clipped`).toBeLessThanOrEqual(1)
  expect(m.overlaps, `${at}: hit areas overlap`).toEqual([])
  const row = swipeRow(page, name)
  await expectNoClipping(row)
  await expectNoTruncation(page, row)
  await expectTapTargets(page, row)
  await expectTextMin(page, 12, row)
  return m
}

const bringIntoView = async (locator: Locator): Promise<void> => {
  await locator.evaluate((el) => el.scrollIntoView({ block: 'center' }))
}

/** Close or open the card of an exercise to the wanted state by tapping its header. */
const setOpen = async (page: Page, name: string, wanted: boolean): Promise<void> => {
  if ((await isOpen(page, name)) !== wanted) {
    await bringIntoView(header(page, name))
    await header(page, name).tap()
  }
  await expect.poll(() => isOpen(page, name)).toBe(wanted)
  await settle(page)
}

test.describe('the grid of a card, per width and kind', () => {
  for (const width of WIDTHS) {
    for (const { kind, index } of KINDS) {
      test(`${kind} with the longest name at ${width} px: collapsed, open, done and open again`, async ({
        page,
        openApp,
      }) => {
        await page.setViewportSize({ width, height: 800 })
        await openToday(page, openApp, renameExercise(index, LONGEST))
        await start(page)
        await expectNoHorizontalOverflow(page)
        const log: Record<string, number> = {}

        await setOpen(page, LONGEST, false)
        let m = await expectGrid(page, LONGEST, `${kind} collapsed`)
        log.titleLines = m.titleLines
        expect(m.titleLines, 'the longest name wraps, in full').toBeGreaterThanOrEqual(1)
        log.collapsedBaselineDelta = Math.abs(m.titleBaseline - m.howToBaseline)
        log.collapsedBottomPad = m.bottomPad

        await setOpen(page, LONGEST, true)
        m = await expectGrid(page, LONGEST, `${kind} open`)
        log.openBaselineDelta = Math.abs(m.titleBaseline - m.howToBaseline)
        log.openBottomPad = m.bottomPad
        log.openCirclesDelta = Math.abs((m.circlesLeft ?? m.titleLeft) - m.titleLeft)
        const pill = pillOf(page, LONGEST)
        await expect(pill).toBeVisible()
        const pillBox = await pill.boundingBox()
        const groupBox = await group(page, LONGEST).boundingBox()
        // The pill is right-aligned on its own line, whatever the text in it.
        expect(
          Math.abs(
            (pillBox?.x ?? 0) +
              (pillBox?.width ?? 0) -
              ((groupBox?.x ?? 0) + (groupBox?.width ?? 0) - 16),
          ),
        ).toBeLessThanOrEqual(1)
        if (width === 390 && kind === 'weight_reps')
          await shot(page, swipeRow(page, LONGEST), 'longest-open')

        await swipe(page, swipeRow(page, LONGEST), 0.7, 0.1)
        await expect.poll(() => isDone(page, LONGEST)).toBe(true)
        await setOpen(page, LONGEST, false)
        m = await expectGrid(page, LONGEST, `${kind} done`)
        expect(m.metaLeft).toBeCloseTo(m.titleLeft, 0)
        log.doneBottomPad = m.bottomPad
        await expect(group(page, LONGEST).locator('[data-meta-icon]')).toBeVisible()
        if (width === 390 && kind === 'weight_reps')
          await shot(page, swipeRow(page, LONGEST), 'longest-done')

        await setOpen(page, LONGEST, true)
        await expectGrid(page, LONGEST, `${kind} done and open`)
        writeMetrics({ [`grid-${kind}-${width}`]: log })
      })
    }
  }

  test('every row of the day keeps the grid, 5 exercises at 360 px', async ({ page, openApp }) => {
    await page.setViewportSize({ width: 360, height: 800 })
    await openToday(page, openApp)
    await start(page)
    for (const name of [
      BENCH,
      PRESS,
      'Incline Dumbbell Bench Press with Neutral Grip',
      PUSH_UP,
      PLANK,
    ]) {
      await expectGrid(page, name, name)
    }
  })

  test('a preview row has the same grid, with the rest and no progress', async ({
    page,
    openApp,
  }) => {
    await openToday(page, openApp)
    await page.getByRole('button', { name: 'Show exercises' }).click()
    await settle(page)
    for (const name of [BENCH, PUSH_UP, PLANK]) await expectGrid(page, name, `preview ${name}`)
    await expect(page.getByText('4 × 6–8').first()).toBeVisible()
    await expect(page.getByRole('img', { name: /sets done/ })).toHaveCount(0)
    await shot(page, workoutCard(page), 'preview')
  })
})

test.describe('focus mode', () => {
  test('the first exercise not done opens at Start; only one row is open', async ({
    page,
    openApp,
  }) => {
    await openToday(page, openApp)
    await start(page)
    expect(await isOpen(page, BENCH)).toBe(true)
    await expect(
      page.locator('[role="group"] button[data-head][aria-expanded="true"]'),
    ).toHaveCount(1)
    await expect(circle(page, PUSH_UP, 1)).toHaveCount(0)
    await shot(page, workoutCard(page), 'started')
  })

  test('finishing the open exercise opens the next one; a tap opens another and closes the first', async ({
    page,
    openApp,
  }) => {
    await openToday(page, openApp)
    await start(page)
    await tapSets(page, BENCH, 1, 4)
    await expect.poll(() => isDone(page, BENCH)).toBe(true)
    expect(await isOpen(page, PRESS)).toBe(true)
    expect(await isOpen(page, BENCH)).toBe(false)
    await expect(
      page.locator('[role="group"] button[data-head][aria-expanded="true"]'),
    ).toHaveCount(1)
    await header(page, PUSH_UP).tap()
    expect(await isOpen(page, PUSH_UP)).toBe(true)
    expect(await isOpen(page, PRESS)).toBe(false)
    await tapSets(page, PUSH_UP, 1, 3)
    // Push-up is done: the next one after it still to do is Plank (the press is still to do, but behind).
    expect(await isOpen(page, PLANK)).toBe(true)
    await expectNoHorizontalOverflow(page)
    await shot(page, workoutCard(page), 'two-done')
  })

  test('unconfirming a set of a finished exercise opens it again', async ({ page, openApp }) => {
    await openToday(page, openApp)
    await start(page)
    await tapSets(page, BENCH, 1, 4)
    await header(page, BENCH).tap()
    await circle(page, BENCH, 4).tap()
    await skipRest(page)
    await expect.poll(() => isDone(page, BENCH)).toBe(false)
    expect(await isOpen(page, BENCH)).toBe(true)
  })

  test('a collapsed row opens from the keyboard (Enter and Space); circles and the pill work from it', async ({
    page,
    openApp,
  }) => {
    await openToday(page, openApp)
    await start(page)
    const head = header(page, PRESS)
    await head.focus()
    await page.keyboard.press('Enter')
    await expect.poll(() => isOpen(page, PRESS)).toBe(true)
    await page.keyboard.press('Space')
    await expect.poll(() => isOpen(page, PRESS)).toBe(false)
    await page.keyboard.press('Enter')
    await expect.poll(() => isOpen(page, PRESS)).toBe(true)
    await circle(page, PRESS, 1).focus()
    await page.keyboard.press('Enter')
    await expect.poll(() => setPressed(page, PRESS, 1)).toBe(true)
    await skipRest(page)
    await pillOf(page, PRESS).focus()
    await page.keyboard.press('Enter')
    await expect(page.getByRole('dialog')).toBeVisible()
  })

  test('a row has an accessible progress label and decorative dots', async ({ page, openApp }) => {
    await openToday(page, openApp)
    await start(page)
    await expect(group(page, PUSH_UP).getByRole('img', { name: '0 of 3 sets done' })).toBeVisible()
    await header(page, PUSH_UP).tap()
    await tapSets(page, PUSH_UP, 1, 2)
    await header(page, PUSH_UP).tap()
    await expect(group(page, PUSH_UP).getByRole('img', { name: '2 of 3 sets done' })).toBeVisible()
    const dots = await group(page, PUSH_UP).locator('[data-progress] .rounded-pill').count()
    expect(dots).toBe(3)
  })

  test('the page does not scroll by itself when the next row is on screen, and scrolls to it when it is not', async ({
    page,
    openApp,
  }) => {
    // A tall window: the whole day is on screen, so nothing opens out of sight.
    await page.setViewportSize({ width: 390, height: 1400 })
    await openToday(page, openApp)
    await start(page)
    const before = await page.evaluate(() => window.scrollY)
    await tapSets(page, BENCH, 1, 4)
    await expect.poll(() => isOpen(page, PRESS)).toBe(true)
    expect(await page.evaluate(() => window.scrollY)).toBe(before)

    // A short window: the row that opens is below the fold, so the page moves the least that shows it.
    await page.setViewportSize({ width: 390, height: 520 })
    await page.evaluate(() => window.scrollTo(0, 0))
    await header(page, PUSH_UP).tap()
    await expect.poll(() => isOpen(page, PUSH_UP)).toBe(true)
    await bringIntoView(header(page, PUSH_UP))
    await tapSets(page, PUSH_UP, 1, 3)
    await expect.poll(() => isOpen(page, PLANK)).toBe(true)
    await expect
      .poll(async () => {
        const box = await group(page, PLANK).boundingBox()
        const viewport = page.viewportSize()?.height ?? 0
        return box ? box.y + box.height <= viewport + 1 : false
      })
      .toBe(true)
  })
})

test.describe('the value pill and the editor sheet', () => {
  test('the pill shows weight and reps; the sheet has large steppers, the target and last time; the numbers are used by the next set', async ({
    page,
    openApp,
  }) => {
    await openToday(page, openApp)
    await start(page)
    const pill = pillOf(page, BENCH)
    await expect(pill).toContainText(/\d+(\.\d)? kg × 8/)
    await pill.tap()
    const sheet = page.getByRole('dialog')
    await expect(sheet).toBeVisible()
    await expect(sheet.getByText(/Last time/)).toBeVisible()
    await expect(sheet.getByText(/Target/)).toBeVisible()
    const plus = sheet.getByRole('button', { name: `Increase reps for ${BENCH}` })
    expect((await plus.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(56)
    await plus.tap()
    await expectTapTargets(page, sheet)
    await expectTextMin(page, 12, sheet)
    await shot(page, null, 'editor-sheet')
    await sheet.getByRole('button', { name: 'Done' }).tap()
    await expect(sheet).toHaveCount(0)
    await expect(pill).toContainText('× 9')
    await circle(page, BENCH, 1).tap()
    await expect(circle(page, BENCH, 1)).toContainText('9')
  })

  test('a bodyweight exercise has reps and an Add weight button, a hold has seconds', async ({
    page,
    openApp,
  }) => {
    await openToday(page, openApp)
    await start(page)
    await header(page, PUSH_UP).tap()
    await pillOf(page, PUSH_UP).tap()
    let sheet = page.getByRole('dialog')
    await expect(sheet.getByRole('textbox', { name: `Reps for ${PUSH_UP}` })).toBeVisible()
    await expect(sheet.getByRole('textbox', { name: `Weight in kg for ${PUSH_UP}` })).toHaveCount(0)
    await expect(sheet.getByRole('button', { name: 'Add weight' })).toBeVisible()
    await sheet.getByRole('button', { name: 'Done' }).tap()
    await expect(sheet).toHaveCount(0)
    await header(page, PLANK).tap()
    await pillOf(page, PLANK).tap()
    sheet = page.getByRole('dialog')
    await expect(sheet.getByRole('textbox', { name: `Seconds for ${PLANK}` })).toBeVisible()
    await expect(sheet.getByRole('textbox', { name: `Reps for ${PLANK}` })).toHaveCount(0)
  })

  test('a heavy load fits at 320 px', async ({ page, openApp }) => {
    await page.setViewportSize({ width: 320, height: 640 })
    await openToday(page, openApp, heavy)
    await start(page)
    await expect(pillOf(page, BENCH)).toContainText('142.5 kg × 12')
    await expectGrid(page, BENCH, 'heavy load')
  })
})

test.describe('the swipe', () => {
  test('confirms every set left with the numbers shown, rests once, completes; swiping back keeps hand-confirmed sets', async ({
    page,
    openApp,
    fake,
  }) => {
    page.on('dialog', (d) => void d.accept())
    await openToday(page, openApp)
    await start(page)
    const row = swipeRow(page, BENCH)
    await tapSets(page, BENCH, 1, 1)
    await swipe(page, row, 0.7, 0.1)
    await expect.poll(() => isDone(page, BENCH)).toBe(true)
    await setOpen(page, BENCH, true)
    for (const n of [1, 2, 3, 4]) expect(await setPressed(page, BENCH, n), `set ${n}`).toBe(true)
    await expect(page.getByRole('timer')).toHaveCount(1)
    await swipe(page, row, 0.1, 0.8)
    await expect.poll(() => isDone(page, BENCH)).toBe(false)
    expect(await setPressed(page, BENCH, 1)).toBe(true)
    for (const n of [2, 3, 4]) expect(await setPressed(page, BENCH, n), `set ${n}`).toBe(false)
    // A tap on a set takes the sets from it on back and ends the swipe's record: nothing is left to take back.
    await swipe(page, row, 0.7, 0.1)
    await expect.poll(() => isDone(page, BENCH)).toBe(true)
    await setOpen(page, BENCH, true)
    await circle(page, BENCH, 2).tap()
    await expect.poll(() => isDone(page, BENCH)).toBe(false)
    await circle(page, BENCH, 2).tap()
    await skipRest(page)
    expect(await setPressed(page, BENCH, 1)).toBe(true)
    expect(await setPressed(page, BENCH, 2)).toBe(true)
    expect(await setPressed(page, BENCH, 3)).toBe(false)

    // The logged data is complete: a swipe on another exercise sends all of its sets, with the pill's numbers.
    await swipe(page, swipeRow(page, PUSH_UP), 0.7, 0.1)
    await expect.poll(() => isDone(page, PUSH_UP)).toBe(true)
    await skipRest(page)
    await page.getByRole('button', { name: 'Done', exact: true }).tap()
    await expect.poll(() => fake.callsOf('log_session').length).toBe(1)
    const payload = fake.callsOf('log_session')[0]?.args.payload as {
      sets: { exercise_key: string; set_index: number; weight_kg: number; reps: number }[]
    }
    const pushUps = payload.sets.filter((s) => s.exercise_key === 'push-up')
    expect(pushUps.map((s) => s.set_index)).toEqual([1, 2, 3])
    expect(pushUps.every((s) => s.weight_kg === 0 && s.reps === 12)).toBe(true)
    expect(
      payload.sets
        .filter((s) => s.exercise_key === 'flat-barbell-bench-press')
        .map((s) => s.set_index),
    ).toEqual([1, 2])
    expect(Object.keys(payload.sets[0] ?? {}).sort()).not.toContain('swipe')
  })

  test('says "N sets confirmed" with Undo, also for a swipe on a collapsed row; Undo takes exactly those back', async ({
    page,
    openApp,
  }) => {
    await openToday(page, openApp)
    await start(page)
    await swipe(page, swipeRow(page, PUSH_UP), 0.7, 0.1)
    await expect.poll(() => isDone(page, PUSH_UP)).toBe(true)
    const toast = page.getByRole('status').filter({ hasText: 'sets confirmed' })
    await expect(toast).toContainText('3 sets confirmed')
    await expectTapTargets(page, toast)
    await expectTextMin(page, 12, toast)
    await shot(page, null, 'toast')
    // The open row did not change: the swipe was on another row.
    expect(await isOpen(page, BENCH)).toBe(true)
    await toast.getByRole('button', { name: 'Undo' }).tap()
    await expect(toast).toHaveCount(0)
    await expect.poll(() => isDone(page, PUSH_UP)).toBe(false)
    expect(await isOpen(page, BENCH)).toBe(true)
    await setOpen(page, PUSH_UP, true)
    for (const n of [1, 2, 3]) expect(await setPressed(page, PUSH_UP, n)).toBe(false)
  })

  test('Undo after a swipe on the open row puts the focus back on it', async ({
    page,
    openApp,
  }) => {
    await openToday(page, openApp)
    await start(page)
    await swipe(page, swipeRow(page, BENCH), 0.7, 0.1)
    await expect.poll(() => isDone(page, BENCH)).toBe(true)
    expect(await isOpen(page, PRESS)).toBe(true)
    await page.getByRole('status').getByRole('button', { name: 'Undo' }).tap()
    await expect.poll(() => isDone(page, BENCH)).toBe(false)
    expect(await isOpen(page, BENCH)).toBe(true)
    expect(await isOpen(page, PRESS)).toBe(false)
  })
})

/** The drawn circles of an exercise, as boxes: used to check that no state moves or resizes them. */
const circleBoxes = (
  page: Page,
  name: string,
): Promise<{ x: number; y: number; w: number; h: number }[]> =>
  page.evaluate((cardName) => {
    const g = [...document.querySelectorAll<HTMLElement>('[role="group"]')].find(
      (el) => el.getAttribute('aria-label') === cardName,
    )
    const buttons = [...(g?.querySelectorAll<HTMLElement>('[data-set-state]') ?? [])]
    return buttons.map((b) => {
      const r = b.firstElementChild as HTMLElement // layout size: a pressed circle is scaled by a transform
      const h = b.getBoundingClientRect()
      return {
        x: Math.round(h.x),
        y: Math.round(h.y),
        w: r.offsetWidth,
        h: r.offsetHeight,
      }
    })
  }, name)

const states = (page: Page, name: string): Promise<string[]> =>
  group(page, name)
    .locator('[data-set-state]')
    .evaluateAll((els) => els.map((e) => e.getAttribute('data-set-state') ?? ''))

const NUDGED = /motion-set-nudge border-text-primary/
const drawn = (page: Page, name: string, n: number): Locator =>
  circle(page, name, n).locator('> span')

test.describe('sets are confirmed in order', () => {
  test('a tap on circle 4 first confirms nothing and highlights circle 1; then 1 to 4 in order, a rest each time, and the exercise completes', async ({
    page,
    openApp,
  }) => {
    await openToday(page, openApp)
    await start(page)
    await expect(circle(page, BENCH, 4)).toHaveAttribute('aria-disabled', 'true')
    await expect(circle(page, BENCH, 4)).toHaveAttribute(
      'aria-label',
      new RegExp(`^Set 4 of 4 for ${escapeRe(BENCH)}, confirm set 1 first$`),
    )
    await circle(page, BENCH, 4).tap({ force: true }) // Playwright calls aria-disabled not enabled; a finger still taps
    await expect(drawn(page, BENCH, 1)).toHaveClass(NUDGED)
    await expect(page.getByRole('button', { name: 'Skip' })).toHaveCount(0)
    for (const n of [1, 2, 3, 4]) expect(await setPressed(page, BENCH, n), `set ${n}`).toBe(false)
    expect(await states(page, BENCH)).toEqual(['next', 'later', 'later', 'later'])
    for (const n of [1, 2, 3, 4]) {
      await circle(page, BENCH, n).tap()
      await expect(page.getByRole('button', { name: 'Skip' })).toBeVisible()
      await skipRest(page)
      if (n < 4) expect(await isDone(page, BENCH)).toBe(false)
    }
    await expect.poll(() => isDone(page, BENCH)).toBe(true)
  })

  test('a tap on circle 2 with 1 to 3 done clears 2 to 4 with the message; Undo puts them back; the last set undoes alone', async ({
    page,
    openApp,
  }) => {
    await openToday(page, openApp)
    await start(page)
    await tapSets(page, BENCH, 1, 3)
    await circle(page, BENCH, 2).tap()
    const toast = page.getByRole('status').filter({ hasText: 'sets cleared' })
    await expect(toast).toContainText('2 sets cleared')
    expect(await setPressed(page, BENCH, 1)).toBe(true)
    for (const n of [2, 3, 4]) expect(await setPressed(page, BENCH, n), `set ${n}`).toBe(false)
    expect(await states(page, BENCH)).toEqual(['done', 'next', 'later', 'later'])
    await toast.getByRole('button', { name: 'Undo' }).tap()
    await expect(toast).toHaveCount(0)
    for (const n of [1, 2, 3]) expect(await setPressed(page, BENCH, n), `set ${n}`).toBe(true)
    expect(await setPressed(page, BENCH, 4)).toBe(false)
    expect(await states(page, BENCH)).toEqual(['done', 'done', 'done', 'next'])
    // The last confirmed set undoes alone, with no message.
    await circle(page, BENCH, 3).tap()
    await expect(page.getByRole('status').filter({ hasText: 'cleared' })).toHaveCount(0)
    expect(await setPressed(page, BENCH, 2)).toBe(true)
    expect(await setPressed(page, BENCH, 3)).toBe(false)
  })

  test('the sets sent are numbered 1 to n without a gap, after taps, undo and confirming again', async ({
    page,
    openApp,
    fake,
  }) => {
    page.on('dialog', (d) => void d.accept())
    await openToday(page, openApp)
    await start(page)
    await circle(page, BENCH, 3).tap({ force: true }) // ignored
    await tapSets(page, BENCH, 1, 4)
    await setOpen(page, BENCH, true)
    await circle(page, BENCH, 3).tap() // clears 3 and 4
    await tapSets(page, BENCH, 3, 3)
    await page.getByRole('button', { name: 'Done', exact: true }).tap()
    await expect.poll(() => fake.callsOf('log_session').length).toBe(1)
    const payload = fake.callsOf('log_session')[0]?.args.payload as {
      sets: { exercise_key: string; set_index: number }[]
    }
    const bench = payload.sets.filter((s) => s.exercise_key === 'flat-barbell-bench-press')
    expect(bench.map((s) => s.set_index)).toEqual([1, 2, 3])
  })

  test('the circles keep their place and size in every state, 44 px, no overflow; the not-yet ones stay readable', async ({
    page,
    openApp,
  }) => {
    await openToday(page, openApp)
    await start(page)
    const g = group(page, BENCH)
    const before = await circleBoxes(page, BENCH)
    expect(before).toHaveLength(4)
    await circle(page, BENCH, 3).tap({ force: true }) // a nudge
    await settle(page)
    expect(await circleBoxes(page, BENCH)).toEqual(before)
    await tapSets(page, BENCH, 1, 2)
    await settle(page)
    expect(await circleBoxes(page, BENCH)).toEqual(before)
    expect(await states(page, BENCH)).toEqual(['done', 'done', 'next', 'later'])
    await expectTapTargets(page, g)
    await expectNoHorizontalOverflow(page)
    await expectNoClipping(g)
    // The hit areas touch but never overlap.
    const boxes = await g
      .locator('[data-set-state]')
      .evaluateAll((els) =>
        els.map((e) => e.getBoundingClientRect()).map((r) => ({ l: r.left, r: r.right })),
      )
    for (let i = 1; i < boxes.length; i += 1)
      expect(boxes[i]?.l).toBeGreaterThanOrEqual(boxes[i - 1]?.r ?? 0)
    // Contrast against the card: the next circle's border and the not-yet number are at least 3:1.
    const ratios = await g.evaluate((root) => {
      const parse = (c: string): number[] => (c.match(/[\d.]+/g) ?? []).slice(0, 3).map(Number)
      const lum = (rgb: number[]): number => {
        const [r = 0, gg = 0, b = 0] = rgb.map((v) => {
          const x = v / 255
          return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4
        })
        return 0.2126 * r + 0.7152 * gg + 0.0722 * b
      }
      const ratio = (a: number[], b: number[]): number => {
        const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x)
        return ((hi ?? 0) + 0.05) / ((lo ?? 0) + 0.05)
      }
      let bg = [0, 0, 0]
      for (let el: HTMLElement | null = root as HTMLElement; el; el = el.parentElement) {
        const c = getComputedStyle(el).backgroundColor
        if (!/rgba\(.*, 0\)|transparent/.test(c)) {
          bg = parse(c)
          break
        }
      }
      const spanOf = (state: string): HTMLElement =>
        root.querySelector(`[data-set-state="${state}"]`)?.firstElementChild as HTMLElement
      const next = spanOf('next')
      const later = spanOf('later')
      return {
        nextBorder: ratio(parse(getComputedStyle(next).borderTopColor), bg),
        laterNumber: ratio(
          parse(getComputedStyle(later.firstElementChild as HTMLElement).color),
          bg,
        ),
      }
    })
    expect(ratios.nextBorder, 'next circle border').toBeGreaterThanOrEqual(3)
    expect(ratios.laterNumber, 'not-yet number').toBeGreaterThanOrEqual(3)
    await shot(page, g, 'sequential')
  })
})

test.describe('the floating timer and rest bar never cover a control', () => {
  /**
   * The tappable things inside the page content that intersect the timer pill or the rest bar. Without `only`, every
   * one in the window; with it, just that element (a control the page scrolled to).
   */
  const covered = (page: Page, only?: Locator): Promise<string[]> =>
    (only ? only.elementHandle() : Promise.resolve(null)).then((handle) =>
      page.evaluate((target) => {
        const pills = [...document.querySelectorAll<HTMLElement>('[role="timer"], button')].filter(
          (el) => {
            const s = getComputedStyle(el)
            return (
              s.position === 'fixed' &&
              (el.getAttribute('role') === 'timer' || el.textContent?.includes('⏱'))
            )
          },
        )
        const boxes = pills.map((p) => p.getBoundingClientRect())
        const out: string[] = []
        const candidates = target
          ? [target as HTMLElement]
          : [...document.querySelectorAll<HTMLElement>('button, a[href], input, [role="button"]')]
        for (const el of candidates) {
          if (el.closest('[inert], [aria-hidden="true"]') || pills.some((p) => p.contains(el)))
            continue
          if (el.closest('nav')) continue
          const r = el.getBoundingClientRect()
          if (r.width === 0 || r.height === 0 || r.bottom < 0 || r.top > window.innerHeight)
            continue
          for (const b of boxes) {
            const w = Math.min(r.right, b.right) - Math.max(r.left, b.left)
            const h = Math.min(r.bottom, b.bottom) - Math.max(r.top, b.top)
            if (w > 1 && h > 1)
              out.push(el.getAttribute('aria-label') ?? el.textContent?.trim() ?? el.tagName)
          }
        }
        return out
      }, handle),
    )

  test('at the bottom of the page and after scrolling to each set circle, the pills cover nothing', async ({
    page,
    openApp,
  }) => {
    await openToday(page, openApp, eightExercises)
    await start(page)
    await circle(page, BENCH, 1).tap() // the rest bar shows now, above the timer pill
    await expect(page.getByRole('timer')).toBeVisible()
    await expect(page.locator('button', { hasText: '⏱' })).toBeVisible()
    for (const n of [1, 2, 3, 4]) {
      await circle(page, BENCH, n).evaluate((el) => el.scrollIntoView({ block: 'center' }))
      await settle(page)
      expect(await covered(page, circle(page, BENCH, n)), `circle ${n}`).toEqual([])
    }
    await pillOf(page, BENCH).evaluate((el) => el.scrollIntoView({ block: 'center' }))
    expect(await covered(page, pillOf(page, BENCH)), 'the value pill').toEqual([])
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight))
    await settle(page)
    expect(await covered(page), 'bottom of the page').toEqual([])
    await expect(page.getByRole('button', { name: 'Done', exact: true })).toBeVisible()
    await expect(page.getByRole('button', { name: 'Cancel', exact: true })).toBeVisible()
    await shot(page, null, 'bottom')
  })
})

test.describe('how tall the day is', () => {
  for (const width of [390, 360]) {
    test(`an 8-exercise day at ${width} px`, async ({ page, openApp }) => {
      await page.setViewportSize({ width, height: 844 })
      await openToday(page, openApp, eightExercises)
      await start(page)
      await expect(page.getByRole('button', { name: /^How to:/ })).toHaveCount(8)
      await expectNoHorizontalOverflow(page)
      await expectTapTargets(page)
      await expectNoTruncation(page)
      const page_height = await page.evaluate(() =>
        Math.max(document.documentElement.scrollHeight, document.body.scrollHeight),
      )
      const list = Math.round((await workoutCard(page).boundingBox())?.height ?? 0)
      writeMetrics({ [`day8At${width}`]: page_height, [`day8CardAt${width}`]: list })
      console.log(
        `[exercise-card] ${projectName()} 8 exercises at ${width}px: page ${page_height}, card ${list}`,
      )
      if (width === 390) await shot(page, workoutCard(page), 'day8')
    })
  }
})
