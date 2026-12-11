import { registerSW } from 'virtual:pwa-register'
import { render } from 'preact'
import { App } from './App'
import { ErrorBoundary } from './components/ErrorBoundary'
import './index.css'
import { logger, setErrorReporter } from './logger'
import { setDayZone } from './stats/localDay'
import { updateGate } from './updateGate'
import { reloadApp } from './utils/reloadApp'
import { migrateStorageKeys, rememberedZone } from './utils/userData'

// A new deploy's service worker waits. Taking over, and then the reload once it controls this page (also when
// another open page made it take over), both go through the gate: only with no workout, no open sheet and the
// page off screen (updateGate.ts). `workbox-window` is its own lazy chunk, loaded after the page has loaded.
const updateSW = registerSW({
  onNeedRefresh: () => updateGate.waiting(() => void updateSW(true)),
  onNeedReload: () => updateGate.waiting(() => location.reload()),
  onRegisterError: (error) => logger.warn('sw', error),
})
const reportHidden = (): void => updateGate.setHidden(document.visibilityState === 'hidden')
reportHidden()
document.addEventListener('visibilitychange', reportHidden)

// Errors leave the page through one lazy chunk: it sends nothing while signed out and never throws.
setErrorReporter((scope, error) => {
  import('./clientOps').then((m) => m.reportClientError(scope, error)).catch(() => undefined)
})
// What no code caught: an exception in an event handler, a promise nobody awaited.
window.addEventListener('error', (e) => logger.error('error', e.error ?? e.message))
window.addEventListener('unhandledrejection', (e) => logger.error('reject', e.reason))

// The days of the app follow the zone the server holds for the person: read the remembered one now, so the
// first render is not drawn in the device's zone and corrected later (syncTimezone confirms it once signed in).
// The key carry-over comes first: nothing has read storage yet (every read is inside a function).
try {
  migrateStorageKeys(localStorage)
  setDayZone(rememberedZone(localStorage))
} catch (error) {
  logger.warn('zone', error)
}

// A stale chunk after a deploy: reload once per session (the guard keeps a missing file from looping), into the
// waiting version when there is one, since the old version's chunk is gone from the server.
window.addEventListener('vite:preloadError', () => {
  try {
    if (sessionStorage.getItem('preload-reloaded')) return
    sessionStorage.setItem('preload-reloaded', '1')
  } catch (error) {
    logger.warn('preload', error)
    return
  }
  reloadApp()
})

render(
  <ErrorBoundary>
    <App />
  </ErrorBoundary>,
  // biome-ignore lint/style/noNonNullAssertion: element is guaranteed in index.html
  document.getElementById('app')!,
)
