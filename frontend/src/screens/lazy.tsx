// The full screens App shows only on some paths, each a lazy chunk named in `frontend/lazy-chunks.json`, so the
// entry holds what a signed-in person's first screen needs. A chunk that must open offline is also named in
// `frontend/offline-chunks.json` (precached).
import type { AuthGateProps } from '../components/AuthGate'
import type { TermsGateProps } from '../components/TermsGate'
import { logger } from '../logger'
import { lazyComponent } from '../utils/lazyComponent'
import { hasStoredSession } from '../utils/userData'
import { Blank } from './Blank'
import type { NotEnrolledProps } from './NotEnrolled'
import type { PreferencesHoldingProps } from './PreferencesHolding'

/** The sign-in screen: a signed-in person never needs it. Precached, so a signed-out phone still opens it offline. */
export const AuthGate = lazyComponent<AuthGateProps>(
  () => import('../components/AuthGate').then((m) => m.AuthGate),
  () => <Blank />,
)

// No stored session (a first visit, or signed out): sign-in is the screen to come, so its chunk loads beside the
// session check instead of after it. A failure here is retried when the screen renders.
try {
  if (!hasStoredSession(localStorage)) AuthGate.preload().catch((e) => logger.warn('auth-gate', e))
} catch (error) {
  logger.warn('auth-gate', error)
}

/** The privacy-notice gate: shown once per notice version, before onboarding or the plan. */
export const TermsGate = lazyComponent<TermsGateProps>(
  () => import('../components/TermsGate').then((m) => m.TermsGate),
  () => <Blank />,
)

/** The first-run form, shown once (and to edit the answers). */
export const OnboardingForm = lazyComponent(
  () => import('../components/OnboardingForm').then((m) => m.OnboardingForm),
  () => <Blank />,
)

/** Not on the list: reached only from the server's answer, so online. */
export const NotEnrolled = lazyComponent<NotEnrolledProps>(
  () => import('./NotEnrolled').then((m) => m.NotEnrolled),
  () => <Blank />,
)

/** Waiting for the first block: reached only from the server's answer, so online. */
export const PreferencesHolding = lazyComponent<PreferencesHoldingProps>(
  () => import('./PreferencesHolding').then((m) => m.PreferencesHolding),
  () => <Blank />,
)

/** Loads the screens above that used to be in the entry, so a test that draws one can assert on it at once. */
export const preloadScreens = (): Promise<unknown> =>
  Promise.all([AuthGate.preload(), NotEnrolled.preload(), PreferencesHolding.preload()])
