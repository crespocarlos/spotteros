// The `test` every spec imports: a fake Supabase wired into the browser context, a signed-in start, and the check
// that nothing tried to leave the machine.
import { test as base, expect } from '@playwright/test'
import { FakeSupabase, SESSION_KEY, sessionJson } from './fakeSupabase.ts'
import type { PersonaName, World } from './fixtures.ts'

interface Fixtures {
  fake: FakeSupabase
  /** Open the app at a hash route as `persona`, signed in (or signed out with `signedIn: false`). */
  openApp: (options?: {
    persona?: PersonaName
    route?: string
    signedIn?: boolean
    /** localStorage entries written before the app starts. */
    storage?: Record<string, string>
    /** Change the person's data before the app asks for it (a long title, a heavy lift). */
    mutate?: (world: World) => void
  }) => Promise<void>
}

export const test = base.extend<Fixtures>({
  fake: async ({ context, baseURL }, use) => {
    const fake = new FakeSupabase(new URL(baseURL ?? 'http://127.0.0.1:4173').host)
    await fake.install(context)
    await use(fake)
    // A request to any other host was aborted; the test fails so it cannot go unnoticed.
    expect(fake.foreign, 'requests that left the fake backend and the dev server').toEqual([])
    // A function, argument or table the fake does not list was answered 404, as the real Data API would.
    expect(
      fake.unmatched,
      'requests the fake Supabase does not serve (FAKE_RPCS, FAKE_TABLES)',
    ).toEqual([])
  },
  openApp: async ({ page, fake }, use) => {
    await use(
      async ({
        persona = 'active',
        route = '#/today',
        signedIn = true,
        storage = {},
        mutate,
      } = {}) => {
        fake.persona(persona)
        mutate?.(fake.world)
        const entries = { ...storage }
        if (signedIn) entries[SESSION_KEY] = JSON.stringify(sessionJson())
        // Written once per new document, before any script of the page runs; a reload keeps what the app wrote.
        await page.addInitScript((seed) => {
          if (sessionStorage.getItem('e2e-seeded')) return
          sessionStorage.setItem('e2e-seeded', '1')
          for (const [k, v] of Object.entries(seed)) localStorage.setItem(k, v)
        }, entries)
        await page.goto(`/${route}`)
      },
    )
  },
})

export { expect }
