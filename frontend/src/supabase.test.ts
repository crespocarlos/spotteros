import assert from 'node:assert/strict'
import test from 'node:test'
import { createClient, storageKeyFor } from './supabase.ts'

const URL_ = 'https://abcdefghij.supabase.co'
const ANON = 'anon-key-for-tests'
const LEGACY_KEY = 'sb-abcdefghij-auth-token'

class MemoryStorage {
  readonly map = new Map<string, string>()
  getItem(key: string): string | null {
    return this.map.get(key) ?? null
  }
  setItem(key: string, value: string): void {
    this.map.set(key, value)
  }
  removeItem(key: string): void {
    this.map.delete(key)
  }
}

/** The JSON supabase-js 2.x writes under `sb-<ref>-auth-token` (auth-js `_saveSession`: the session as is). */
const storedSession = (over: Record<string, unknown> = {}) => ({
  access_token: 'access-token-1',
  token_type: 'bearer',
  expires_in: 3600,
  expires_at: Math.floor(Date.now() / 1000) + 3600,
  refresh_token: 'refresh-token-1',
  user: {
    id: '11111111-1111-4111-8111-111111111111',
    aud: 'authenticated',
    role: 'authenticated',
    email: 'a@example.com',
    app_metadata: { provider: 'email', providers: ['email'] },
    user_metadata: {},
    created_at: '2026-01-01T00:00:00Z',
  },
  ...over,
})

interface Seen {
  url: string
  headers: Headers
}

const recordingFetch = (seen: Seen[], body: unknown = []): typeof fetch =>
  (async (input: string | URL | Request, init?: RequestInit) => {
    seen.push({ url: String(input), headers: new Headers(init?.headers) })
    return new Response(JSON.stringify(body), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    })
  }) as typeof fetch

test('the storage key is the one supabase-js used: sb-<first host label>-auth-token', () => {
  assert.equal(storageKeyFor(URL_), LEGACY_KEY)
  assert.equal(storageKeyFor('http://localhost:54321'), 'sb-localhost-auth-token')
})

test('a session stored under the legacy key is read, and nothing is requested to read it', async () => {
  const storage = new MemoryStorage()
  storage.setItem(LEGACY_KEY, JSON.stringify(storedSession()))
  const seen: Seen[] = []
  const client = createClient(URL_, ANON, {
    storage,
    fetch: recordingFetch(seen),
    autoRefreshToken: false,
  })
  const { data, error } = await client.auth.getSession()
  assert.equal(error, null)
  assert.equal(data.session?.access_token, 'access-token-1')
  assert.equal(data.session?.refresh_token, 'refresh-token-1')
  assert.equal(data.session?.user.email, 'a@example.com')
  assert.deepEqual(seen, [])
})

test('an expired legacy session is refreshed with its stored refresh token, and the new one is saved under the same key', async () => {
  const storage = new MemoryStorage()
  storage.setItem(
    LEGACY_KEY,
    JSON.stringify(storedSession({ expires_at: Math.floor(Date.now() / 1000) - 60 })),
  )
  const calls: { url: string; body: string }[] = []
  const refreshed = storedSession({
    access_token: 'access-token-2',
    refresh_token: 'refresh-token-2',
  })
  const fetchStub = (async (input: string | URL | Request, init?: RequestInit) => {
    calls.push({ url: String(input), body: String(init?.body ?? '') })
    return new Response(JSON.stringify(refreshed), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    })
  }) as typeof fetch
  const client = createClient(URL_, ANON, { storage, fetch: fetchStub, autoRefreshToken: false })
  const { data } = await client.auth.getSession()
  assert.equal(data.session?.access_token, 'access-token-2')
  assert.equal(calls.length, 1)
  assert.match(calls[0]?.url ?? '', /\/auth\/v1\/token\?grant_type=refresh_token$/)
  assert.deepEqual(JSON.parse(calls[0]?.body ?? '{}'), { refresh_token: 'refresh-token-1' })
  const saved = JSON.parse(storage.getItem(LEGACY_KEY) ?? '{}')
  assert.equal(saved.refresh_token, 'refresh-token-2')
  assert.deepEqual([...storage.map.keys()], [LEGACY_KEY])
})

test('a table request carries apikey and the signed-in access token', async () => {
  const storage = new MemoryStorage()
  storage.setItem(LEGACY_KEY, JSON.stringify(storedSession()))
  const seen: Seen[] = []
  const client = createClient(URL_, ANON, {
    storage,
    fetch: recordingFetch(seen),
    autoRefreshToken: false,
  })
  await client.from('sessions').select('id')
  assert.equal(seen.length, 1)
  assert.ok(seen[0]?.url.startsWith(`${URL_}/rest/v1/sessions`))
  assert.equal(seen[0]?.headers.get('apikey'), ANON)
  assert.equal(seen[0]?.headers.get('authorization'), 'Bearer access-token-1')
})

test('an rpc call carries the same headers', async () => {
  const storage = new MemoryStorage()
  storage.setItem(LEGACY_KEY, JSON.stringify(storedSession()))
  const seen: Seen[] = []
  const client = createClient(URL_, ANON, {
    storage,
    fetch: recordingFetch(seen, { state: 'active' }),
    autoRefreshToken: false,
  })
  const res = await client.rpc('enrollment')
  assert.deepEqual(res.data, { state: 'active' })
  assert.ok(seen[0]?.url.startsWith(`${URL_}/rest/v1/rpc/enrollment`))
  assert.equal(seen[0]?.headers.get('apikey'), ANON)
  assert.equal(seen[0]?.headers.get('authorization'), 'Bearer access-token-1')
})

test('without a session the anon key is both the apikey and the bearer', async () => {
  const seen: Seen[] = []
  const client = createClient(URL_, ANON, {
    storage: new MemoryStorage(),
    fetch: recordingFetch(seen),
    autoRefreshToken: false,
  })
  await client.from('sessions').select('id')
  assert.equal(seen[0]?.headers.get('apikey'), ANON)
  assert.equal(seen[0]?.headers.get('authorization'), `Bearer ${ANON}`)
})

test('a signed-out client (storage emptied) stops sending the old token', async () => {
  const storage = new MemoryStorage()
  storage.setItem(LEGACY_KEY, JSON.stringify(storedSession()))
  const seen: Seen[] = []
  const client = createClient(URL_, ANON, {
    storage,
    fetch: recordingFetch(seen),
    autoRefreshToken: false,
  })
  await client.from('sessions').select('id')
  await client.auth.signOut({ scope: 'local' })
  await client.from('sessions').select('id')
  const last = seen[seen.length - 1]
  assert.equal(last?.headers.get('authorization'), `Bearer ${ANON}`)
})
