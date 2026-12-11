import { expectSmallScreenReady, expectTextMin, screenshot } from './support/layout.ts'
import { expect, test } from './support/test.ts'

test.describe('A new block on request', () => {
  test.beforeEach(async ({ page, openApp }) => {
    await openApp({ route: '#/plan' })
    await expect(page.getByRole('heading', { name: /^Day \d+ of \d+$/ })).toBeVisible()
  })

  test('Plan asks for a new block with a reason, shows it pending, and shows what the coach used', async ({
    page,
    fake,
  }) => {
    await page.getByRole('button', { name: 'Ask for a new block' }).click()
    const sheet = page.getByRole('dialog')
    await expect(sheet.getByText('You can ask twice in 30 days. 2 left.')).toBeVisible()
    await sheet.getByRole('button', { name: 'Too hard' }).click()
    await expect(sheet.getByRole('button', { name: 'Too hard' })).toHaveAttribute(
      'aria-pressed',
      'true',
    )
    await expectSmallScreenReady(page)
    await expectTextMin(page, 12)
    await screenshot(page, 'new-block-sheet')
    await sheet.getByRole('button', { name: 'Ask for a new block' }).click()
    await expect(sheet.getByRole('status')).toHaveText(
      'Requested. Your new block usually arrives within a day.',
    )
    expect(fake.callsOf('request_new_block').map((c) => c.args)).toEqual([{ reason: 'too_hard' }])
    await sheet.getByRole('button', { name: 'Close' }).click()
    await expect(sheet).toHaveCount(0)

    // Opened again while the request is open: the pending state, no picker.
    await page.getByRole('button', { name: 'Ask for a new block' }).click()
    await expect(page.getByRole('dialog').getByRole('status')).toHaveText(
      'Requested. Your new block usually arrives within a day.',
    )
    await expect(page.getByRole('dialog').getByRole('button', { name: 'Too hard' })).toHaveCount(0)
    await page.getByRole('dialog').getByRole('button', { name: 'Close' }).click()

    await page.getByRole('button', { name: 'What the coach used for this block' }).click()
    const inputs = page.getByRole('dialog')
    await expect(
      inputs.getByRole('heading', { name: 'What the coach used for this block' }),
    ).toBeVisible()
    await expect(inputs.getByText('Get stronger')).toBeVisible()
    await expect(inputs.getByText('83% of planned')).toBeVisible()
    await expect(inputs.getByText('The coach', { exact: true })).toBeVisible()
    await expect(inputs.getByText(/Your notes and injuries were used too/)).toBeVisible()
    await expectSmallScreenReady(page)
    await screenshot(page, 'coach-inputs-sheet')
  })
})
