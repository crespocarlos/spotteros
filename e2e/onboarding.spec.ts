import type { Page } from '@playwright/test'
import {
  expectNoClipping,
  expectNoHorizontalOverflow,
  expectNoTruncation,
  expectSmallScreenReady,
  screenshot,
  settle,
} from './support/layout.ts'
import { expect, test } from './support/test.ts'

const step = (page: Page, n: number) => page.getByText(`Step ${n} of 4`, { exact: false }).first()
const next = (page: Page) => page.getByRole('button', { name: 'Next', exact: true })
const back = (page: Page) => page.getByRole('button', { name: 'Back', exact: true })

// The choice cards hide their radio input (the card is the label): a person taps the card.
const card = (page: Page, name: RegExp) =>
  page.locator('label', { has: page.getByRole('radio', { name }) })

const fillAbout = async (page: Page) => {
  await card(page, /Intermediate/).click()
  await card(page, /Strength and size/).click()
}

const toSchedule = async (page: Page) => {
  await fillAbout(page)
  await next(page).click()
  await expect(step(page, 2)).toBeVisible()
  // A new step takes the focus a moment after it shows (so a screen reader starts at its title): wait for it, or it
  // would take the focus back from whatever a test focused in between.
  await expect(page.getByRole('region', { name: 'Schedule' })).toBeFocused()
}

test.describe('onboarding, four steps', () => {
  test.beforeEach(async ({ openApp }) => {
    await openApp({ persona: 'needs-preferences' })
  })

  test('step 1 asks for experience and goal, and says what is missing', async ({ page }) => {
    await expect(page.getByRole('heading', { name: 'Set up your training' })).toBeVisible()
    await expect(step(page, 1)).toBeVisible()
    await expectSmallScreenReady(page)
    await screenshot(page, 'onboarding-1-about')

    await next(page).click()
    await expect(page.getByText('Pick your experience level.')).toBeVisible()
    await expect(page.getByText('Pick a goal.')).toBeVisible()
    await expect(page.getByRole('alert').filter({ hasText: 'Please fix' })).toBeVisible()
    await expect(step(page, 1)).toBeVisible()
    await expectNoHorizontalOverflow(page)
    await screenshot(page, 'onboarding-1-about-errors')
  })

  test('Back keeps the answers, and the Schedule step needs days and a length', async ({
    page,
  }) => {
    await toSchedule(page)
    await expectSmallScreenReady(page)
    await screenshot(page, 'onboarding-2-schedule')

    await next(page).click()
    await expect(page.getByText('Choose how many days a week you can train.')).toBeVisible()
    await expect(page.getByText('Choose a workout length.')).toBeVisible()
    await screenshot(page, 'onboarding-2-schedule-errors')

    await back(page).click()
    await expect(step(page, 1)).toBeVisible()
    await expect(page.getByRole('radio', { name: /Intermediate/ })).toBeChecked()
    await expect(page.getByRole('radio', { name: /Strength and size/ })).toBeChecked()
  })

  test('Equipment: a preset, then the three states of an item', async ({ page }) => {
    await toSchedule(page)
    await page.getByRole('radio', { name: '4', exact: true }).click()
    await page.getByLabel(/Workout length/).selectOption('60')
    await next(page).click()
    await expect(step(page, 3)).toBeVisible()

    await next(page).click()
    await expect(page.getByText('Pick at least one piece of equipment.')).toBeVisible()

    await page.getByRole('button', { name: 'Commercial gym' }).click()
    await expect(page.getByRole('button', { name: 'Commercial gym' })).toHaveAttribute(
      'aria-pressed',
      'true',
    )
    const total = page.locator('[data-equipment-total]')
    await expect(total).toContainText(/\d+ have/)

    // Open a category and cycle one item: have it, never use it, not selected.
    const category = page.getByRole('button', { name: /Free Weights/ })
    await category.click()
    await expect(category).toHaveAttribute('aria-expanded', 'true')
    const barbell = page.getByRole('button', { name: /^Barbell, / })
    await expect(barbell).toHaveAttribute('aria-label', /have it\. Tap to mark never use/)
    await barbell.click()
    await expect(barbell).toHaveAttribute('aria-label', /never use\. Tap to mark not selected/)
    await expect(total).toContainText(/\d+ have · 1 avoid/)
    await barbell.click()
    await expect(barbell).toHaveAttribute('aria-label', /not selected\. Tap to mark have it/)
    await barbell.click()

    await expectSmallScreenReady(page)
    await expectNoClipping(page.locator('form'))
    await screenshot(page, 'onboarding-3-equipment', { fullPage: true })
  })

  test('the draft survives a reload, and the save sends the right profile', async ({
    page,
    fake,
  }) => {
    await toSchedule(page)
    await page.getByRole('radio', { name: '4', exact: true }).click()
    await page.getByRole('checkbox', { name: /flexible/ }).check()
    await expect(page.getByText('4 days a week, up to 5 when it suits you.')).toBeVisible()
    await page.getByLabel(/Workout length/).selectOption('60')
    await next(page).click()
    await page.getByRole('button', { name: 'Commercial gym' }).click()

    // A reload keeps the draft on the device: same step, same answers. The draft is written after the render, so
    // wait for it as a person's next reload would.
    await expect
      .poll(() =>
        page.evaluate(() => {
          const key = Object.keys(localStorage).find((k) =>
            k.startsWith('spotter_onboarding_draft:'),
          )
          return key
            ? (JSON.parse(localStorage.getItem(key) ?? '{}').values?.equipment?.length ?? 0)
            : 0
        }),
      )
      .toBeGreaterThan(10)
    await page.reload()
    await expect(step(page, 3)).toBeVisible()
    await expect(page.getByRole('button', { name: 'Commercial gym' })).toHaveAttribute(
      'aria-pressed',
      'true',
    )
    await back(page).click()
    await expect(page.getByRole('radio', { name: '4', exact: true })).toHaveAttribute(
      'aria-checked',
      'true',
    )
    await expect(page.getByLabel(/Workout length/)).toHaveValue('60')
    await next(page).click()
    await next(page).click()

    await expect(step(page, 4)).toBeVisible()
    await page.getByRole('button', { name: 'Knee', exact: true }).click()
    await page.getByLabel('Details').fill('left knee, no deep squats')
    await expectSmallScreenReady(page)
    await expectNoClipping(page.locator('form'))
    await screenshot(page, 'onboarding-4-health', { fullPage: true })

    await page.getByRole('button', { name: 'Save and continue' }).click()
    await expect.poll(() => fake.callsOf('save_profile').length).toBe(1)
    const call = fake.callsOf('save_profile')[0]
    expect(call?.args.mode).toBe('submit')
    expect(call?.args.profile).toMatchObject({
      experience: 'intermediate',
      goal: 'powerbuilding',
      days_min: 4,
      days_max: 5,
      session_minutes: 60,
      injuries: ['knee'],
      injury_note: 'left knee, no deep squats',
      avoid_equipment: [],
    })
    const profile = call?.args.profile as { equipment: string[] }
    expect(profile.equipment.length).toBeGreaterThan(10)
    // Saved: the person waits for the first block.
    await expect(
      page.getByRole('heading', { name: /first block|working on|being built|on its way/i }).first(),
    ).toBeVisible()
    await expectNoHorizontalOverflow(page)
    await screenshot(page, 'onboarding-waiting')
  })
})

// The owner's bug #2: seven "days per week" controls in one row, on every phone width.
const WIDTHS = [320, 360, 375, 390, 412]

test.describe('Schedule step, days per week', () => {
  test('seven cells in ONE row at every phone width, 44 px high and tappable', async ({
    page,
    openApp,
  }) => {
    await openApp({ persona: 'needs-preferences' })
    await toSchedule(page)
    const group = page.getByRole('radiogroup', { name: 'Days per week' })
    await expect(group).toBeVisible()
    const radios = group.getByRole('radio')
    await expect(radios).toHaveCount(7)

    for (const width of WIDTHS) {
      await page.setViewportSize({ width, height: 740 })
      await settle(page)
      const boxes = await radios.evaluateAll((els) =>
        els.map((el) => {
          const r = el.getBoundingClientRect()
          return { top: Math.round(r.top), left: r.left, right: r.right, w: r.width, h: r.height }
        }),
      )
      expect(
        new Set(boxes.map((b) => b.top)).size,
        `one row at ${width}px: ${JSON.stringify(boxes.map((b) => b.top))}`,
      ).toBe(1)
      for (const b of boxes) {
        expect(b.h, `cell height at ${width}px`).toBeGreaterThanOrEqual(44)
        expect(b.w, `cell width at ${width}px`).toBeGreaterThanOrEqual(36)
        expect(b.right, `inside the window at ${width}px`).toBeLessThanOrEqual(width)
      }
      // Equal cells, each next to the last.
      const widths = boxes.map((b) => b.w)
      expect(Math.max(...widths) - Math.min(...widths)).toBeLessThan(1)
      await expectNoHorizontalOverflow(page)
      await expectNoClipping(group)
      await screenshot(page, `schedule-days-${width}`)
    }

    // Every cell can be tapped, selects exactly itself and says so with more than colour.
    for (const n of [1, 4, 7]) {
      await radios.nth(n - 1).tap()
      await expect(radios.nth(n - 1)).toHaveAttribute('aria-checked', 'true')
      await expect(group.locator('[aria-checked="true"]')).toHaveCount(1)
      const weight = await radios
        .nth(n - 1)
        .evaluate((el) => Number(getComputedStyle(el).fontWeight))
      expect(weight).toBeGreaterThanOrEqual(700)
    }
    // Seven days cannot be flexible.
    await expect(page.getByRole('checkbox', { name: /flexible/ })).toBeDisabled()
  })

  test('arrow keys move and select', async ({ page, openApp }) => {
    await openApp({ persona: 'needs-preferences' })
    await toSchedule(page)
    const group = page.getByRole('radiogroup', { name: 'Days per week' })
    await group.getByRole('radio', { name: '3', exact: true }).focus()
    await page.keyboard.press('ArrowRight')
    await expect(group.getByRole('radio', { name: '4', exact: true })).toHaveAttribute(
      'aria-checked',
      'true',
    )
    await expect(group.getByRole('radio', { name: '4', exact: true })).toBeFocused()
    await page.keyboard.press('ArrowLeft')
    await expect(group.getByRole('radio', { name: '3', exact: true })).toHaveAttribute(
      'aria-checked',
      'true',
    )
    await expectNoTruncation(page)
  })
})

test.describe('every onboarding step and the Preferences page at 320 px', () => {
  test('nothing wraps badly, overflows, truncates or is too small to tap', async ({
    page,
    openApp,
  }) => {
    await openApp({ persona: 'needs-preferences' })
    await page.setViewportSize({ width: 320, height: 640 })
    const check = async (name: string) => {
      await expectSmallScreenReady(page)
      await expectNoClipping(page.locator('form'))
      await screenshot(page, `narrow-${name}`, { fullPage: true })
    }
    await check('1-about')
    await toSchedule(page)
    await page.getByRole('radio', { name: '4', exact: true }).click()
    await page.getByLabel(/Workout length/).selectOption('60')
    await check('2-schedule')
    await next(page).click()
    await page.getByRole('button', { name: 'Commercial gym' }).click()
    for (const category of await page.getByRole('button', { name: /have( ·|$)/ }).all()) {
      await category.click()
    }
    await check('3-equipment-open')
    await next(page).click()
    await check('4-health')
  })

  test('Preferences, one long page', async ({ page, openApp }) => {
    await openApp({ route: '#/today' })
    await page.setViewportSize({ width: 320, height: 640 })
    await page.getByRole('button', { name: 'Settings' }).click()
    await page.getByRole('dialog').getByRole('button', { name: 'Preferences' }).click()
    await expect(page.getByRole('heading', { name: 'Update preferences' }).first()).toBeVisible()
    await expectSmallScreenReady(page)
    await expectNoClipping(page.locator('form'))
    await screenshot(page, 'narrow-preferences', { fullPage: true })
  })
})
