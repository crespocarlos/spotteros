import { afterEach, describe, expect, it } from 'vitest'
import { createClient } from './supabase'

// The browser path: no storage option, so the session comes from the page's real `localStorage`,
// where an installed phone already holds it under the key supabase-js used.
describe('createClient in the browser', () => {
  afterEach(() => localStorage.clear())

  it('reads a session that supabase-js stored in localStorage', async () => {
    localStorage.setItem(
      'sb-abcdefghij-auth-token',
      JSON.stringify({
        access_token: 'stored-access',
        token_type: 'bearer',
        expires_in: 3600,
        expires_at: Math.floor(Date.now() / 1000) + 3600,
        refresh_token: 'stored-refresh',
        user: { id: '11111111-1111-4111-8111-111111111111', email: 'a@example.com' },
      }),
    )
    const client = createClient('https://abcdefghij.supabase.co', 'anon', {
      autoRefreshToken: false,
    })
    const { data } = await client.auth.getSession()
    expect(data.session?.access_token).toBe('stored-access')
    expect(data.session?.user.email).toBe('a@example.com')
  })

  it('has no session when nothing is stored', async () => {
    const client = createClient('https://abcdefghij.supabase.co', 'anon', {
      autoRefreshToken: false,
    })
    const { data } = await client.auth.getSession()
    expect(data.session).toBeNull()
  })
})
