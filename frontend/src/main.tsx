import { render } from 'preact'
import { App } from './App'
import { ErrorBoundary } from './components/ErrorBoundary'
import './index.css'
import { logger, setErrorReporter } from './logger'
import { setDayZone } from './stats/localDay'
import { migrateStorageKeys, rememberedZone } from './utils/userData'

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

// A stale chunk after a deploy: reload once per session (the guard keeps a missing file from looping).
window.addEventListener('vite:preloadError', () => {
  try {
    if (sessionStorage.getItem('preload-reloaded')) return
    sessionStorage.setItem('preload-reloaded', '1')
  } catch (error) {
    logger.warn('preload', error)
    return
  }
  location.reload()
})

render(
  <ErrorBoundary>
    <App />
  </ErrorBoundary>,
  // biome-ignore lint/style/noNonNullAssertion: element is guaranteed in index.html
  document.getElementById('app')!,
)
