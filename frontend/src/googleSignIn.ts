// Sign in with Google through Google Identity Services, inside the page: no redirect, which is the
// fragile part of OAuth in an installed iPhone app. Google gets the SHA-256 of a random nonce and
// Supabase gets the raw value, so a stolen ID token cannot be replayed.
import { googleClientId } from './googleClientId'

const SCRIPT_URL = 'https://accounts.google.com/gsi/client'

interface CredentialResponse {
  credential: string
}

interface GoogleIdApi {
  initialize(config: {
    client_id: string
    callback: (response: CredentialResponse) => void
    nonce: string
    use_fedcm_for_prompt: boolean
  }): void
  renderButton(
    parent: HTMLElement,
    options: { theme: string; size: string; text: string; shape: string; width: number },
  ): void
}

declare global {
  interface Window {
    google?: { accounts: { id: GoogleIdApi } }
  }
}

let scriptPromise: Promise<void> | null = null

const loadScript = (): Promise<void> => {
  if (window.google?.accounts?.id) return Promise.resolve()
  if (scriptPromise !== null) return scriptPromise
  scriptPromise = new Promise<void>((resolve, reject) => {
    const script = document.createElement('script')
    script.src = SCRIPT_URL
    script.async = true
    script.onload = () => resolve()
    script.onerror = () => {
      scriptPromise = null
      reject(
        new Error('Could not load Google sign-in. Check your connection, or use an email code.'),
      )
    }
    document.head.appendChild(script)
  })
  return scriptPromise
}

const toHex = (bytes: ArrayBuffer): string =>
  [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, '0')).join('')

const newNonce = async (): Promise<{ raw: string; hashed: string }> => {
  const random = crypto.getRandomValues(new Uint8Array(32))
  const raw = toHex(random.buffer)
  const hashed = toHex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(raw)))
  return { raw, hashed }
}

/**
 * Draw the "Sign in with Google" button into `parent`. `onCredential` receives the ID token and the
 * raw nonce to hand to Supabase. Rejects with a message the sign-in screen can show.
 */
export const renderGoogleButton = async (
  parent: HTMLElement,
  onCredential: (credential: string, rawNonce: string) => void | Promise<void>,
): Promise<void> => {
  const clientId = googleClientId(import.meta.env.VITE_GOOGLE_CLIENT_ID)
  if (!clientId) throw new Error('Google sign-in is not configured (VITE_GOOGLE_CLIENT_ID).')
  await loadScript()
  const api = window.google?.accounts.id
  if (!api) throw new Error('Could not load Google sign-in.')
  const nonce = await newNonce()
  api.initialize({
    client_id: clientId,
    callback: (response) => onCredential(response.credential, nonce.raw),
    nonce: nonce.hashed,
    use_fedcm_for_prompt: true,
  })
  api.renderButton(parent, {
    theme: 'filled_black',
    size: 'large',
    text: 'signin_with',
    shape: 'pill',
    width: 280,
  })
}
