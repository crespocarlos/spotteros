import { registerSW } from 'virtual:pwa-register'
import { render } from 'preact'
import { App } from './App'
import { reportClientError } from './clientOps'
import { ErrorBoundary } from './components/ErrorBoundary'
import './index.css'
import { logger, setErrorReporter } from './logger'
import { setDayZone } from './stats/localDay'
import { createUpdater, updateGate } from './updateGate'
import { reloadApp } from './utils/reloadApp'
import { migrateStorageKeys, rememberedZone } from './utils/userData'

// A new deploy's service worker waits. Taking over, and then the reload once it controls this page (also when
// another open page made it take over), both go through the gate: only with no workout, no open sheet and the
// page off screen, unless the person pressed Reload (updateGate.ts). `workbox-window` is its own chunk (the
// plugin loads it with a dynamic import after the page has loaded), precached with the rest.
let registration: ServiceWorkerRegistration | undefined
const sw = navigator.serviceWorker as ServiceWorkerContainer | undefined
const hadController = Boolean(sw?.controller)
const takeOver = createUpdater({
  gate: updateGate,
  updateSW: () => void updateSW(true),
  hasWaiting: () => Boolean(registration?.waiting),
  onControllerChange: (handler) => sw?.addEventListener('controllerchange', handler),
  wasControlled: sw
    ? sw
        .getRegistration()
        .then((r) => hadController || Boolean(r?.active))
        .catch((error) => {
          logger.warn('sw', error)
          return hadController
        })
    : Promise.resolve(false),
  reload: () => location.reload(),
})
const updateSW = registerSW({
  onNeedRefresh: () => updateGate.waiting(takeOver),
  // The controllerchange handler above reloads, through the gate; without this the plugin would reload at once.
  onNeedReload: () => {},
  onRegisteredSW: (_url, r) => {
    registration = r
  },
  onRegisterError: (error) => logger.warn('sw', error),
})
// The runtime cache older versions filled with lazy chunks; remove this once those installs are gone (mid-2027).
if ('caches' in window) caches.delete('lazy-chunks').catch((error) => logger.warn('sw', error))
const reportHidden = (): void => updateGate.setHidden(document.visibilityState === 'hidden')
reportHidden()
document.addEventListener('visibilitychange', reportHidden)

// Errors leave the page through `clientOps`: it sends nothing while signed out and never throws. Never
// `logger.error` on a failure here, which would report again.
setErrorReporter((scope, error) => {
  reportClientError(scope, error).catch((failure: unknown) => logger.warn('report', failure))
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
// waiting version when there is one, since the old version's chunk is gone from the server. This reload is
// automatic, so only when the app is known idle with no sheet open (not during a workout, sign-in or a form):
// otherwise lazyComponent's fallback offers Reload.
window.addEventListener('vite:preloadError', () => {
  if (updateGate.busy()) return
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
