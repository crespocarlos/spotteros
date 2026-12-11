import type { Session } from '@supabase/auth-js'
import { setClientProvider } from './data'
import { logger } from './logger'
import { type AppClient, createClient } from './supabase'
import { recordsStore } from './utils/recordsStore'
import { clearUserData } from './utils/userData'

export interface AuthData {
  access_token: string
  refresh_token: string
  expires_at: number
  token_type: string
  user: { id: string; email: string }
}

/** The app is missing its Supabase settings: shown on the sign-in screen instead of crashing. */
class AuthConfigError extends Error {}

let client: AppClient | null = null

// Created on first use, so a missing setting is an error the sign-in screen can show, not a crash
// while the page loads.
const getClient = (): AppClient => {
  if (client) return client
  const url = import.meta.env.VITE_SUPABASE_URL as string | undefined
  const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined
  if (!url || !anonKey) {
    throw new AuthConfigError(
      'Sign-in is not configured (VITE_SUPABASE_URL, VITE_SUPABASE_ANON_KEY).',
    )
  }
  client = createClient(url, anonKey)
  return client
}

const toAuthData = (session: Session): AuthData => ({
  access_token: session.access_token,
  refresh_token: session.refresh_token,
  expires_at: session.expires_at ?? 0,
  token_type: session.token_type,
  user: { id: session.user.id, email: session.user.email ?? '' },
})

/** The stored session, refreshed when it has expired; null when signed out. */
export const loadSession = async (): Promise<AuthData | null> => {
  const { data, error } = await getClient().auth.getSession()
  if (error || !data.session) return null
  return toAuthData(data.session)
}

/** Called with the new session on sign-in, token refresh and sign-out (null). Returns an unsubscribe. */
export const onAuthChange = (callback: (auth: AuthData | null) => void): (() => void) => {
  const { data } = getClient().auth.onAuthStateChange((_event, session) => {
    callback(session ? toAuthData(session) : null)
  })
  return () => data.subscription.unsubscribe()
}

/** Email the person a one-time code. The email template must contain {{ .Token }}. */
export const requestEmailCode = async (email: string): Promise<void> => {
  const { error } = await getClient().auth.signInWithOtp({
    email,
    // Stays true: the gate is the "Before User Created" hook (db/migrations/019_invite_first.sql), which
    // lets a new account in only for an address on the list or reserved with an invite code. With
    // false, a new invitee could not sign up at all.
    options: { shouldCreateUser: true },
  })
  if (error) throw new Error(error.message)
}

export const verifyEmailCode = async (email: string, code: string): Promise<AuthData> => {
  const { data, error } = await getClient().auth.verifyOtp({ email, token: code, type: 'email' })
  if (error || !data.session) throw new Error(error?.message ?? 'That code did not work.')
  return toAuthData(data.session)
}

/** Sign in with the ID token Google Identity Services returned. `rawNonce` is the unhashed nonce. */
export const signInWithGoogleToken = async (
  credential: string,
  rawNonce: string,
): Promise<AuthData> => {
  const { data, error } = await getClient().auth.signInWithIdToken({
    provider: 'google',
    token: credential,
    nonce: rawNonce,
  })
  if (error || !data.session) throw new Error(error?.message ?? 'Google sign-in failed.')
  return toAuthData(data.session)
}

/**
 * Sign out. By default it also removes everything stored for the person (plans, progress, the plan
 * cache). A sign-out forced by the server (`clearData: false`) keeps local progress: the next
 * person to sign in on this device clears it, and the same person gets it back.
 */
export const signOut = async ({
  clearData = true,
}: {
  clearData?: boolean
} = {}): Promise<void> => {
  try {
    await getClient().auth.signOut()
  } catch (error) {
    logger.warn('signout', error)
    /* not configured or offline: still clear what is stored */
  }
  // The earlier bests of a workout are the person's data too, held in memory only.
  recordsStore.clear()
  if (!clearData) return
  await clearUserData({
    storage: localStorage,
    caches: typeof caches === 'undefined' ? undefined : caches,
  })
}

// The data module reaches Supabase through this client; it never imports this file.
setClientProvider(getClient)
