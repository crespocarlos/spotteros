import { gotItIfShown } from './support/flows.ts'
import { expectNoHorizontalOverflow, screenshot } from './support/layout.ts'
import { expect, test } from './support/test.ts'

// The one spec that lets the service worker run: offline, the page itself comes from the precache.
test.use({ serviceWorkers: 'allow' })

test('offline, after Today has loaded once, a reload still shows the plan', async ({
  page,
  context,
  openApp,
  fake,
}) => {
  await openApp()
  await gotItIfShown(page)
  await expect(page.getByRole('heading', { name: 'Upper body push', level: 3 })).toBeVisible()

  // Wait for the service worker to finish precaching the shell (every probe tolerates a navigation in the middle).
  await expect
    .poll(
      async () => {
        try {
          return await page.evaluate(async () => {
            const names = await caches.keys()
            const precache = names.find((n) => n.includes('precache'))
            return precache ? (await (await caches.open(precache)).keys()).length : 0
          })
        } catch {
          return 0
        }
      },
      { timeout: 30_000 },
    )
    .toBeGreaterThan(3)
  await page.waitForTimeout(500)

  // The route handlers answer before the browser's own offline switch is looked at: take the fake down too.
  fake.offline = true
  await context.setOffline(true)
  await page.reload()
  // No network at all: the saved block is drawn from the device, with a notice that it may be stale. (The hero
  // card needs the history, which is also unreachable, so the workouts are plain rows.)
  await expect(page.getByText('Upper body push')).toBeVisible()
  await expect(page.getByText('Lower body')).toBeVisible()
  await expect(page.getByText('Could not refresh your data')).toBeVisible()
  await expect(page.getByText('Workout in progress')).toHaveCount(0)
  await expectNoHorizontalOverflow(page)
  await screenshot(page, 'offline-today')

  // The whole build is precached: a screen never opened on this device, the privacy notice, opens with no network.
  await page.getByRole('button', { name: 'Settings' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Privacy' }).click()
  await expect(page.getByRole('heading', { name: 'What is stored about you' })).toBeVisible()

  await context.setOffline(false)
})
