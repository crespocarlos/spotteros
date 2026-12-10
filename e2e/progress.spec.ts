import type { Locator, Page } from '@playwright/test'
import { LONG_DAY } from './support/fixtures.ts'
import { tab } from './support/flows.ts'
import {
  expectNoClipping,
  expectNoHorizontalOverflow,
  expectNoTruncation,
  expectTapTargets,
  expectTextMin,
  screenshot,
} from './support/layout.ts'
import { expect, test } from './support/test.ts'

const blockButton = (page: Page, name: RegExp) => page.getByRole('button', { name })

/** The rows of the block a header button controls. */
const rowsOf = async (button: Locator) =>
  button.page().locator(`#${await button.getAttribute('aria-controls')} li`)

test.describe('Progress with 55 workouts', () => {
  test.beforeEach(async ({ page, openApp }) => {
    await openApp({ route: '#/progress' })
    await expect(page.getByRole('region', { name: 'Summary' })).toBeVisible()
  })

  test('the summary header reads the week, the streak, the last workout and the records', async ({
    page,
  }) => {
    const summary = page.getByRole('region', { name: 'Summary' })
    await expect(summary.getByText('workouts this week')).toBeVisible()
    await expect(summary.getByText(/weeks? streak/)).toBeVisible()
    await expect(summary.getByText('last workout')).toBeVisible()
    await expect(summary.getByText(/personal records?/)).toBeVisible()
    await expectNoTruncation(page, summary)
    await expectNoClipping(summary)
    await expectTextMin(page, 12, summary)
    await expectNoHorizontalOverflow(page)
    await screenshot(page, 'progress-summary')
  })

  test('History, Charts and Exercises are one tap apart and never overflow', async ({ page }) => {
    const tabs = page.getByRole('tablist', { name: 'Progress sections' })
    await expectTapTargets(page, tabs)
    await expect(page.getByRole('heading', { name: 'Your workouts' })).toBeVisible()
    await expect(page.getByTestId('calendar')).toBeVisible()
    await expect(page.getByTestId('heatmap')).toBeVisible()
    await expect(page.getByRole('button', { name: /^Block 3, / })).toHaveAttribute(
      'aria-expanded',
      'true',
    )
    await expect(page.getByRole('button', { name: 'Show all 55' })).toHaveCount(0)
    await expectNoHorizontalOverflow(page)
    await expectNoClipping(page.getByTestId('calendar'))
    await screenshot(page, 'progress-history', { fullPage: true })

    await tabs.getByRole('tab', { name: 'Charts' }).click()
    await expect(tabs.getByRole('tab', { name: 'Charts' })).toHaveAttribute('aria-selected', 'true')
    await expectNoHorizontalOverflow(page)

    await tabs.getByRole('tab', { name: 'Exercises' }).click()
    await expect(tabs.getByRole('tab', { name: 'Exercises' })).toHaveAttribute(
      'aria-selected',
      'true',
    )
    await expectNoHorizontalOverflow(page)
    await screenshot(page, 'progress-exercises', { fullPage: true })
  })

  test('the charts draw, each with its takeaway sentence, inside the screen', async ({ page }) => {
    await page.getByRole('tab', { name: 'Charts' }).click()
    const panel = page.getByRole('tabpanel')
    for (const title of [
      'Workouts per week',
      'How hard your workouts felt',
      'Weight lifted per week',
    ]) {
      await expect(panel.getByRole('heading', { name: title })).toBeVisible()
    }
    // 55 workouts unlock every chart: no chart is an empty-state card.
    await expect(panel.getByText(/unlocks|more workouts? (to|and)/i)).toHaveCount(0)
    const charts = panel.locator('svg')
    expect(await charts.count()).toBeGreaterThanOrEqual(3)
    // A wide chart may scroll inside its own box (the newest weeks first in view): that box, or the chart when
    // it does not scroll, must sit inside the screen.
    const outside = await charts.evaluateAll((svgs) =>
      svgs.flatMap((svg) => {
        let el: Element = svg
        for (let p = svg.parentElement; p; p = p.parentElement) {
          const o = getComputedStyle(p).overflowX
          if (o === 'auto' || o === 'scroll') {
            el = p
            break
          }
        }
        const r = el.getBoundingClientRect()
        return r.left < -0.5 || r.right > window.innerWidth + 0.5
          ? [`${Math.round(r.left)} to ${Math.round(r.right)}`]
          : []
      }),
    )
    expect(outside, 'charts outside the screen').toEqual([])
    await expectNoClipping(panel)
    await expectNoTruncation(page, panel)
    await expectTextMin(page, 12, panel)
    await expectTapTargets(page, panel)
    await expectNoHorizontalOverflow(page)
    await screenshot(page, 'progress-charts', { fullPage: true })
  })

  test('only the current block is listed, open; the older blocks are rows of Compare blocks', async ({
    page,
  }) => {
    const current = blockButton(page, /^Block 3, .*current/)
    await expect(current).toHaveAttribute('aria-expanded', 'true')
    await expect(await rowsOf(current)).toHaveCount(6)
    await expect(page.getByRole('heading', { level: 4 })).toHaveCount(1)
    await expect(blockButton(page, /^Block 2, /)).toHaveCount(0)
    await expect(blockButton(page, /older blocks/)).toHaveCount(0)
    await expect(page.getByTestId('block-compare').getByRole('rowheader')).toHaveText([
      'Block 3',
      'Block 2',
      'Block 1',
      'Starter plan',
    ])
    await expect(page.getByRole('button', { name: /Show all/ })).toHaveCount(0)
  })

  test('Compare blocks lists each block: done of planned, effort and minutes', async ({ page }) => {
    const table = page.getByTestId('block-compare')
    await expect(table.getByRole('columnheader')).toHaveText(['Block', 'Done', 'Effort', 'Minutes'])
    await expect(table.getByRole('row')).toHaveCount(5)
    const first = table.getByRole('row').nth(1)
    await expect(first.getByRole('rowheader')).toHaveText('Block 3')
    await expect(first.getByRole('cell').first()).toContainText('6 of 16')
    await expect(first.getByRole('cell').nth(1)).toContainText(
      /(Easy|Light|Moderate|Hard|Max) \d\.\d/,
    )
    await expect(first.getByRole('cell').nth(2)).toHaveText(/^\d+$/)
    await expectNoTruncation(page, table)
    await expectNoClipping(table)
    await expectTextMin(page, 12, table)
  })

  test('the list by block is clean at every phone width', async ({ page }) => {
    const region = page.getByRole('region', { name: 'Your workouts' })
    for (const width of [320, 360, 375, 390, 412]) {
      await page.setViewportSize({ width, height: 800 })
      await expectNoHorizontalOverflow(page)
      await expectTapTargets(page, region)
      await expectTextMin(page, 12, region)
      await expectNoTruncation(page, region)
      await expectNoClipping(region)
    }
    await page.setViewportSize({ width: 320, height: 800 })
    await screenshot(page, 'progress-blocks-320-open', { fullPage: true })
  })

  test('screenshots: collapsed and expanded', async ({ page }) => {
    await region(page).scrollIntoViewIfNeeded()
    await screenshot(page, 'progress-blocks-collapsed', { fullPage: true })
    await screenshot(page, 'progress-blocks-expanded', { fullPage: true })
  })
})

const region = (page: Page): Locator => page.getByRole('region', { name: 'Your workouts' })

test.describe('Progress, a long workout title', () => {
  test('"Your workouts" shows a long title in full', async ({ page, openApp }) => {
    await openApp({
      route: '#/progress',
      mutate: (w) => {
        const newest = w.sessions.at(-1)
        if (newest) {
          newest.day = `${LONG_DAY} with an extra finisher`
          newest.effort = 4
        }
      },
    })
    const list = region(page)
    await expect(
      list.getByText(/Full body, core and conditioning with an extra finisher/),
    ).toBeVisible()
    await expectNoTruncation(page, list)
    await expectNoClipping(list)
  })
})

test.describe('Progress with no history', () => {
  test('says honestly that nothing is there yet, and unlocks nothing it cannot draw', async ({
    page,
    openApp,
  }) => {
    await openApp({ persona: 'no-history', route: '#/progress' })
    const summary = page.getByRole('region', { name: 'Summary' })
    await expect(summary.getByText('None yet')).toBeVisible()
    await expect(summary.getByText('0 of 4')).toBeVisible()
    await expect(page.getByRole('heading', { name: 'Your workouts' })).toBeVisible()
    await expect(page.getByTestId('block-compare')).toHaveCount(0)
    await expect(page.getByText(/Finish your first workout and it shows up here/)).toBeVisible()
    await expectNoHorizontalOverflow(page)
    await screenshot(page, 'progress-empty-history')

    await page.getByRole('tab', { name: 'Charts' }).click()
    await expect(page.getByText(/Your first workout unlocks the charts/)).toBeVisible()
    await expectNoHorizontalOverflow(page)
    await expectTapTargets(page)
    await screenshot(page, 'progress-empty-charts')

    await page.getByRole('tab', { name: 'Exercises' }).click()
    await expectNoHorizontalOverflow(page)
    await screenshot(page, 'progress-empty-exercises')
    await tab(page, 'Today').tap()
    await expect(page).toHaveURL(/#\/today$/)
  })
})

test.describe('Progress with one workout', () => {
  test('says the first block is in progress, with no comparison to make', async ({
    page,
    openApp,
  }) => {
    await openApp({
      route: '#/progress',
      mutate: (w) => {
        w.sessions = w.sessions.slice(-1)
        w.sets = []
      },
    })
    await expect(page.getByText('Your first block is in progress: 1 workout so far.')).toBeVisible()
    await expect(page.getByTestId('block-compare')).toHaveCount(0)
    await expect(page.getByRole('button', { name: /^Block 3, / })).toHaveAttribute(
      'aria-expanded',
      'true',
    )
    await expectNoHorizontalOverflow(page)
    await screenshot(page, 'progress-blocks-one-workout')
  })
})

// The owner's real history: 12 blocks over 18 months; block 9 was paused for 22 days (one title, no block_id);
// the current block (14) and block 13 have 12 workouts.
test.describe('Progress with a long history', () => {
  test.beforeEach(async ({ page, openApp }) => {
    await openApp({ persona: 'long-history', route: '#/progress' })
    await expect(page.getByRole('heading', { name: 'Your workouts' })).toBeVisible()
  })

  test('only the current block is listed, and its 12 workouts show 8 then "Show 4 more"', async ({
    page,
  }) => {
    const headers = region(page).getByRole('heading', { level: 4 })
    await expect(headers).toHaveCount(1)
    const current = blockButton(page, /^Block 14, .*current/)
    await expect(current).toHaveAttribute('aria-expanded', 'true')
    await expect(await rowsOf(current)).toHaveCount(8)
    await expect(page.getByRole('button', { name: /older blocks|more blocks/ })).toHaveCount(0)
    const more = page.getByRole('button', { name: 'Show 4 more' })
    await expect(more).toBeVisible()
    await expectTapTargets(page, region(page))
    await more.click()
    await expect(await rowsOf(current)).toHaveCount(12)
    await expect(page.getByRole('button', { name: /^Show \d+ more$/ })).toHaveCount(0)
  })

  test('Compare blocks keeps five rows; "All blocks" lists every block once, the paused one as one block', async ({
    page,
  }) => {
    const table = page.getByTestId('block-compare')
    await expect(table.getByRole('row')).toHaveCount(6)
    await page.getByRole('button', { name: 'All blocks (12)' }).click()
    await expect(table.getByRole('row')).toHaveCount(13)
    const rows = (await table.getByRole('rowheader').allTextContents()).map((t) => t.trim())
    expect(new Set(rows).size, rows.join(' | ')).toBe(rows.length)
    expect(rows.filter((t) => t.startsWith('Block 9'))).toEqual(['Block 9'])
    await expect(
      table.getByRole('row').filter({ has: page.getByRole('rowheader', { name: 'Block 9' }) }),
    ).toContainText('5 of')
    await expectNoTruncation(page, table)
    await expectNoClipping(table)
    await expectTextMin(page, 12, table)
    await expectTapTargets(page, table)
    await page.getByRole('button', { name: 'Show the last 5 blocks' }).click()
    await expect(table.getByRole('row')).toHaveCount(6)
  })

  test('the long list and the full table are clean at every phone width', async ({ page }) => {
    await page.getByRole('button', { name: 'All blocks (12)' }).click()
    await page.getByRole('button', { name: 'Show 4 more' }).click()
    for (const width of [320, 360, 375, 390, 412]) {
      await page.setViewportSize({ width, height: 800 })
      await expectNoHorizontalOverflow(page)
      await expectTapTargets(page, region(page))
      await expectTextMin(page, 12, region(page))
      await expectNoTruncation(page, region(page))
      await expectNoClipping(region(page))
    }
  })

  test('screenshots: the five-row table, and all twelve', async ({ page }) => {
    await region(page).scrollIntoViewIfNeeded()
    await screenshot(page, 'progress-blocks-long-first-five', { fullPage: true })
    await page.getByRole('button', { name: 'All blocks (12)' }).click()
    await screenshot(page, 'progress-blocks-long-all', { fullPage: true })
  })
})
