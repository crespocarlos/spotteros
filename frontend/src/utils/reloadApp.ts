import { updateGate } from '../updateGate'

/**
 * A reload into the newest version: the Reload of `lazyComponent`'s load error, of the crash screen and of its
 * fallback (the person's choice), and the automatic once-per-session reload of main.tsx on `vite:preloadError`
 * (only when the app is known idle and no sheet is open). After a deploy the old version's chunks are gone from the
 * server, so it runs the waiting take-over or reload at once when there is one (updateGate.ts), else reloads the
 * page as it is.
 */
export const reloadApp = (): void => {
  if (!updateGate.applyWaiting()) location.reload()
}
