import { updateGate } from '../updateGate'

/**
 * A reload the person asked for (Reload on a chunk that failed to load, the crash screen). After a deploy the
 * old version's chunks are gone from the server, so it takes the waiting new version when there is one
 * (updateGate.ts), else reloads the page as it is.
 */
export const reloadApp = (): void => {
  if (!updateGate.applyWaiting()) location.reload()
}
