// Before the real-backend test: refuse any setting that does not point at this machine, so the test never reaches a
// hosted project, then wait until the local auth server mails the repo's code template. Here and not in the config,
// which other tools (knip, an editor) load without these settings.
const LOCAL_HOSTS = new Set(['127.0.0.1', 'localhost'])
const WARM_UP_EMAIL = 'warm-up@example.test'
const WARM_UP_SECONDS = 90

/** The code line of the repo's template (supabase/templates/code.html): GoTrue's default email has no such line. */
export const TEMPLATE_CODE = /Enter this code in the app: (\d{6})\b/

const setting = (name: string, local: boolean): string => {
  const value = process.env[name] ?? ''
  if (!value) throw new Error(`${name} is not set: see docs/e2e.md "Against a local Supabase"`)
  if (local && !LOCAL_HOSTS.has(new URL(value).hostname)) {
    throw new Error(`${name} must point at a local Supabase (127.0.0.1 or localhost)`)
  }
  return value
}

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))

/**
 * GoTrue fetches the email templates from the gateway when it starts, often before the gateway listens; a failed
 * fetch falls back to the default email, which has a link but no code, until it fetches again. Ask for a code for a
 * throwaway address until one arrives with the template's code line, so the test's own email uses the template.
 */
async function waitForCodeTemplate(api: string, anonKey: string, mailpit: string): Promise<void> {
  const deadline = Date.now() + WARM_UP_SECONDS * 1000
  const query = `${mailpit}/api/v1/search?query=${encodeURIComponent(`to:${WARM_UP_EMAIL}`)}`
  while (Date.now() < deadline) {
    const sent = await fetch(`${api}/auth/v1/otp`, {
      method: 'POST',
      headers: { apikey: anonKey, 'content-type': 'application/json' },
      body: JSON.stringify({ email: WARM_UP_EMAIL, create_user: true }),
    })
    if (!sent.ok && sent.status !== 429) {
      throw new Error(`the local auth server refused a code: ${sent.status} ${await sent.text()}`)
    }
    await sleep(5000)
    const found = (await (await fetch(query)).json()) as { messages: { Snippet?: string }[] }
    if (found.messages.some((m) => TEMPLATE_CODE.test(m.Snippet ?? ''))) {
      await fetch(`${mailpit}/api/v1/messages`, { method: 'DELETE' })
      return
    }
  }
  throw new Error(`the local auth server sent no email with a code within ${WARM_UP_SECONDS} s`)
}

export default async function prepareLocalSupabase(): Promise<void> {
  const api = setting('E2E_SUPABASE_URL', true)
  const mailpit = setting('E2E_MAILPIT_URL', true)
  const anonKey = setting('E2E_SUPABASE_ANON_KEY', false)
  await waitForCodeTemplate(api, anonKey, mailpit)
}
