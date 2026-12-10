import { logger } from '../logger'

/** A very short tick when an exercise is completed; where `navigator.vibrate` does not exist (iOS) nothing happens. */
export const hapticTick = (): void => {
  try {
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      navigator.vibrate(10)
    }
  } catch (error) {
    logger.warn('haptics', error)
    /* vibration refused (a permissions policy, a desktop browser) */
  }
}
