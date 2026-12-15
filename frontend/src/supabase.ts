// The app's Supabase client from `@supabase/auth-js` and `@supabase/postgrest-js` alone. The session keeps the
// `supabase-js` key `sb-<project ref>-auth-token`, so a signed-in phone stays signed in.
// Only erasable syntax and `.ts` specifiers: `data.ts` imports the types from here and runs under Node.
import { GoTrueClient } from '@supabase/auth-js'
import { PostgrestClient } from '@supabase/postgrest-js'

/** The error object PostgREST returns (the fields the app reads). */
export interface DataError {
  message: string
  code?: string
  details?: string | null
  hint?: string | null
}

/** What `data.ts` needs from the client: the session (to refresh it), table access and function calls. */
export interface DataClient {
  auth: Pick<GoTrueClient, 'getSession' | 'refreshSession'>
  rpc: PostgrestClient['rpc']
  from: PostgrestClient['from']
}

/** What the sign-in module needs on top: the whole auth client. */
export interface AppClient extends DataClient {
  auth: GoTrueClient
}

export interface ClientOptions {
  /** Where the session is kept; the browser's `localStorage` when omitted. */
  storage?: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>
  /** The `fetch` to use (tests pass a stub); the global one when omitted. */
  fetch?: typeof fetch
  /** Refresh the session in the background (on by default). */
  autoRefreshToken?: boolean
}

/** `sb-<project ref>-auth-token`: the ref is the first label of the project URL's host. */
export const storageKeyFor = (supabaseUrl: string): string =>
  `sb-${new URL(supabaseUrl).hostname.split('.')[0]}-auth-token`

export const createClient = (
  supabaseUrl: string,
  anonKey: string,
  { storage, fetch: customFetch, autoRefreshToken = true }: ClientOptions = {},
): AppClient => {
  const base = new URL(supabaseUrl)
  const doFetch: typeof fetch = (...args) => (customFetch ?? globalThis.fetch)(...args)

  const auth = new GoTrueClient({
    url: new URL('auth/v1', base).href,
    headers: { Authorization: `Bearer ${anonKey}`, apikey: anonKey },
    storageKey: storageKeyFor(supabaseUrl),
    persistSession: true,
    autoRefreshToken,
    detectSessionInUrl: false,
    flowType: 'implicit',
    fetch: doFetch,
    ...(storage ? { storage } : {}),
  })

  const withSession: typeof fetch = async (input, init) => {
    const { data } = await auth.getSession()
    const headers = new Headers(init?.headers)
    if (!headers.has('apikey')) headers.set('apikey', anonKey)
    if (!headers.has('Authorization')) {
      headers.set('Authorization', `Bearer ${data.session?.access_token ?? anonKey}`)
    }
    return doFetch(input, { ...init, headers })
  }

  const rest = new PostgrestClient(new URL('rest/v1', base).href, {
    schema: 'public',
    fetch: withSession,
  })

  return {
    auth,
    rpc: rest.rpc.bind(rest),
    from: rest.from.bind(rest),
  }
}
