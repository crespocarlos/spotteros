import { useCallback, useEffect, useState } from 'preact/hooks'
import { type AuthData, loadSession, onAuthChange, signOut } from '../auth'
import { logger } from '../logger'
import { syncUserData } from '../utils/userData'

export type AuthState = 'checking' | 'login' | 'authenticated'

export interface AuthSession {
  authState: AuthState
  auth: AuthData | null
  /** The sign-in service could not be reached: the session is kept and the person can retry. */
  authUnavailable: boolean
  setAuthUnavailable: (value: boolean) => void
  handleAuth: (authData: AuthData) => void
  handleLogout: () => Promise<void>
}

export const useAuthSession = (): AuthSession => {
  const [authState, setAuthState] = useState<AuthState>('checking')
  const [auth, setAuth] = useState<AuthData | null>(null)
  const [authUnavailable, setAuthUnavailable] = useState(false)

  useEffect(() => {
    let active = true
    const apply = async (data: AuthData | null): Promise<void> => {
      if (!active) return
      if (!data) {
        setAuth(null)
        setAuthState('login')
        return
      }
      // A different person than the one the stored data belongs to: clear it and start clean.
      const cleared = await syncUserData({
        storage: localStorage,
        caches: typeof caches === 'undefined' ? undefined : caches,
        userId: data.user.id,
      })
      if (cleared) {
        location.reload()
        return
      }
      if (!active) return
      setAuth(data)
      setAuthState('authenticated')
    }

    loadSession()
      .then(apply)
      .catch(() => apply(null))
    let unsubscribe: (() => void) | undefined
    try {
      unsubscribe = onAuthChange((data) => {
        void apply(data)
      })
    } catch (error) {
      logger.warn('auth', error)
      /* not configured: the sign-in screen explains it */
    }
    return () => {
      active = false
      unsubscribe?.()
    }
  }, [])

  const handleAuth = useCallback((authData: AuthData): void => {
    setAuth(authData)
    setAuthState('authenticated')
  }, [])

  // Sign out, drop everything stored for the person, and reload so nothing of theirs stays in memory.
  const handleLogout = async (): Promise<void> => {
    await signOut()
    location.reload()
  }

  return { authState, auth, authUnavailable, setAuthUnavailable, handleAuth, handleLogout }
}
