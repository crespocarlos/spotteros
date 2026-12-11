import type { Page } from '@playwright/test'
import { loadBrand } from '../frontend/brand-config.ts'
import { TERMS_VERSION } from './support/fixtures.ts'
import {
  expectNoClipping,
  expectNoHorizontalOverflow,
  expectSmallScreenReady,
  screenshot,
} from './support/layout.ts'
import { expect, test } from './support/test.ts'

// The build under test carries the deployment's own name (instance/README.md).
const brand = loadBrand(new URL('../instance/', import.meta.url))

// The health question's radios are hidden inside their labels: a person taps the label.
const answerHealth = (page: Page, name: 'Yes' | 'No') =>
  page.locator('label', { has: page.getByRole('radio', { name, exact: true }) }).click()

test.describe('screens before the plan', () => {
  test('an address that is not on the list gets one next step and an invite code entry', async ({
    page,
    openApp,
    fake,
  }) => {
    await openApp({ persona: 'unenrolled' })
    await expect(
      page.getByText(`This email address isn't on the list for ${brand.name}.`),
    ).toBeVisible()
    await expect(page.getByRole('link', { name: 'Email support' })).toBeVisible()
    await expectSmallScreenReady(page)
    await screenshot(page, 'not-enrolled')

    await page.getByRole('button', { name: 'Have an invite code?' }).click()
    const code = page.getByLabel('Invite code')
    await expect(code).toBeVisible()
    await expectSmallScreenReady(page)
    await expectNoClipping(page.locator('main, #app'))
    await screenshot(page, 'invite-code')

    await code.fill('WRONG-CODE')
    await page.getByRole('button', { name: 'Join' }).click()
    await expect(
      page.getByRole('alert').filter({ hasText: /wrong, already used or expired/ }),
    ).toBeVisible()
    await expectNoHorizontalOverflow(page)
    await screenshot(page, 'invite-code-wrong')

    // A good code puts the person on the list; onboarding (after the notice) follows.
    await code.fill('GOOD-CODE')
    await page.getByRole('button', { name: 'Join' }).click()
    await expect.poll(() => fake.callsOf('redeem_invite').length).toBe(2)
    // On the list now: the privacy notice first, then onboarding.
    await expect(page.getByText('One thing before you start')).toBeVisible()
    await answerHealth(page, 'No')
    await page.getByRole('checkbox').check()
    await page.getByRole('button', { name: 'Continue' }).click()
    await expect(page.getByRole('heading', { name: 'Set up your training' })).toBeVisible()
  })

  test('the privacy notice gate asks once, needs the tick and records the version', async ({
    page,
    openApp,
    fake,
  }) => {
    await openApp({ persona: 'needs-terms' })
    await expect(page.getByText('One thing before you start')).toBeVisible()
    await expectSmallScreenReady(page)
    await screenshot(page, 'terms-gate')
    await page.getByRole('button', { name: 'Continue' }).click()
    await expect(page.getByText('Answer the health question to continue.')).toBeVisible()
    // A "yes" never blocks: it asks to see a doctor and for one more tick.
    await answerHealth(page, 'Yes')
    await expect(page.getByText(/Check with a doctor before you start/)).toBeVisible()
    await expectSmallScreenReady(page)
    await screenshot(page, 'terms-gate-health-yes', { fullPage: true })
    await page.getByRole('checkbox', { name: /I have read the privacy notice/ }).check()
    await page.getByRole('button', { name: 'Continue' }).click()
    await expect(page.getByText('Tick "I understand" to continue.')).toBeVisible()
    expect(fake.callsOf('accept_terms')).toHaveLength(0)
    await page.getByRole('checkbox', { name: /I understand/ }).check()
    await page.getByRole('button', { name: 'Continue' }).click()
    await expect.poll(() => fake.callsOf('accept_terms').length).toBe(1)
    expect(fake.callsOf('accept_terms')[0]?.args.version).toBe(TERMS_VERSION)
    await expect(page.getByRole('heading', { name: 'Set up your training' })).toBeVisible()
  })

  test('the waiting screen explains the wait and offers the ways out', async ({
    page,
    openApp,
  }) => {
    await openApp({ persona: 'holding' })
    await expect(page.getByText(/first block is being prepared/)).toBeVisible()
    for (const name of ['Check again', 'Edit my answers', 'Sign out']) {
      await expect(page.getByRole('button', { name })).toBeVisible()
    }
    await expectSmallScreenReady(page)
    await expectNoClipping(page.locator('#app'))
    await screenshot(page, 'waiting')
  })
})
