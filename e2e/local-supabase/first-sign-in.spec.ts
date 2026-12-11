// A real first sign-in against a local Supabase (playwright.local-supabase.config.ts, docs/e2e.md). Nothing is faked:
// GoTrue mails the code to the local Mailpit, `enrollment()` binds the person enrolled by `people.ts enroll`,
// `accept_terms` and `save_profile` run under row-level security, and a reload reads it all back from Postgres.
import { expect, type Page, test } from '@playwright/test'
import { TEMPLATE_CODE } from './global-setup.ts'

const email = process.env.E2E_EMAIL ?? 'e2e@example.test'
const mailpit = process.env.E2E_MAILPIT_URL ?? ''
const api = new URL(process.env.E2E_SUPABASE_URL ?? 'http://127.0.0.1:54321')

interface MailpitSearch {
  messages: { ID: string }[]
}

/** The code of the newest email to `to` in the local Mailpit, read from the repo template's line only. */
const readCode = async (to: string): Promise<string> => {
  let code = ''
  await expect
    .poll(
      async () => {
        const found = await fetch(
          `${mailpit}/api/v1/search?query=${encodeURIComponent(`to:${to}`)}`,
        )
        const id = ((await found.json()) as MailpitSearch).messages[0]?.ID
        if (!id) return ''
        const message = (await (await fetch(`${mailpit}/api/v1/message/${id}`)).json()) as {
          Text?: string
          HTML?: string
        }
        code = TEMPLATE_CODE.exec(message.Text ?? '')?.[1] ?? ''
        return code
      },
      { message: `an email with a code for ${to} in Mailpit`, timeout: 30_000 },
    )
    .toMatch(/^\d{6}$/)
  return code
}

/** Only the app and the local API are reachable; every other request is aborted and recorded. */
const keepLocal = async (page: Page): Promise<string[]> => {
  const foreign: string[] = []
  const app = new URL(test.info().project.use.baseURL ?? '').host
  await page.context().route('**/*', (route) => {
    const host = new URL(route.request().url()).host
    if (host === app || host === api.host) return route.continue()
    foreign.push(host)
    return route.abort()
  })
  return foreign
}

const card = (page: Page, name: RegExp) =>
  page.locator('label', { has: page.getByRole('radio', { name }) })

test('an enrolled person signs in with an email code, accepts the notice, sets up and waits for the first block', async ({
  page,
}) => {
  const foreign = await keepLocal(page)
  // An earlier run's mail must not answer for this one.
  await fetch(`${mailpit}/api/v1/messages`, { method: 'DELETE' })

  await page.goto('/#/today')
  await page.getByLabel('Email').fill(email)
  await page.getByRole('button', { name: 'Email me a code' }).click()
  await expect(page.getByLabel('Code')).toBeVisible()
  // The last digit submits.
  await page.getByLabel('Code').fill(await readCode(email))

  // The person was enrolled by email before signing in: `enrollment()` binds the account, then the notice gate.
  await expect(page.getByText('One thing before you start')).toBeVisible()
  await page.getByRole('checkbox').check()
  await page.getByRole('button', { name: 'Continue' }).click()

  await expect(page.getByRole('heading', { name: 'Set up your training' })).toBeVisible()
  await card(page, /Intermediate/).click()
  await card(page, /Strength and size/).click()
  await page.getByRole('button', { name: 'Next', exact: true }).click()
  await expect(page.getByRole('region', { name: 'Schedule' })).toBeFocused()
  await page.getByRole('radio', { name: '4', exact: true }).click()
  await page.getByLabel(/Workout length/).selectOption('60')
  await page.getByRole('button', { name: 'Next', exact: true }).click()
  await page.getByRole('button', { name: 'Commercial gym' }).click()
  await page.getByRole('button', { name: 'Next', exact: true }).click()
  await page.getByRole('button', { name: 'Save and continue' }).click()

  const waiting = page.getByText(/first block is being prepared/)
  await expect(waiting).toBeVisible()

  // A reload keeps the session and reads the person back from the database: no gate, no onboarding.
  await page.reload()
  await expect(waiting).toBeVisible()
  await expect(page.getByText('One thing before you start')).toHaveCount(0)
  await expect(page.getByRole('heading', { name: 'Set up your training' })).toHaveCount(0)

  // The Google script is the one request the build makes elsewhere; it is aborted, and the app offers the email code.
  expect(foreign.filter((host) => host !== 'accounts.google.com')).toEqual([])
})
