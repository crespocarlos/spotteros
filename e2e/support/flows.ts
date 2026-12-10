// Small steps several specs share.
import type { Locator, Page } from '@playwright/test'
import { expect } from '@playwright/test'

/** Today with the "What changed and why" card dismissed, so the workout card is the first thing on screen. */
export async function gotItIfShown(page: Page): Promise<void> {
  const got = page.getByRole('button', { name: 'Got it' })
  // A tap, like a finger: WebKit's touch emulation in Playwright 1.65 refuses `click()` ("<html> intercepts").
  if (await got.isVisible().catch(() => false)) await got.tap()
}

/** The hero workout card: found from its title. */
export const dayCard = (page: Page, title: string): Locator =>
  page.getByRole('heading', { name: title, level: 3 })

export async function startNextWorkout(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'Start', exact: true }).first().tap()
  await expect(page.getByText('Workout in progress')).toBeVisible()
}

/** The tab bar, by label. */
export const tab = (page: Page, name: 'Today' | 'Plan' | 'Progress'): Locator =>
  page.getByRole('navigation', { name: 'Main' }).getByRole('button', { name })

/**
 * A swipe with a finger, from `fromFraction` to `toFraction` of the element's width, at its vertical middle. Playwright
 * has no touch drag, and a mouse drag does not reach the row's pointer handlers in WebKit's touch emulation, so the
 * pointer events a finger sends (type touch, down, a dozen moves 16 ms apart, up) are dispatched by the page itself.
 */
export async function swipe(
  _page: Page,
  target: Locator,
  fromFraction: number,
  toFraction: number,
): Promise<void> {
  await target.evaluate(
    async (el, [from, to]) => {
      // Centred, so the row is clear of the fixed bars (tab bar, timer) that would otherwise take the touch.
      el.scrollIntoView({ block: 'center' })
      await new Promise((r) => setTimeout(r, 50))
      const box = el.getBoundingClientRect()
      const y = box.top + box.height / 2
      const at = (fraction: number) => box.left + box.width * fraction
      const start = document.elementFromPoint(at(from as number), y) ?? el
      const send = (type: string, x: number) =>
        start.dispatchEvent(
          new PointerEvent(type, {
            pointerId: 7,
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
      send('pointerdown', at(from as number))
      const steps = 12
      for (let i = 1; i <= steps; i += 1) {
        send(
          'pointermove',
          at((from as number) + (((to as number) - (from as number)) * i) / steps),
        )
        await new Promise((r) => setTimeout(r, 16))
      }
      send('pointerup', at(to as number))
    },
    [fromFraction, toFraction],
  )
}
