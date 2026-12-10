import { logger } from '../logger'

// A short double beep from Web Audio. iOS only lets an AudioContext make sound once it was created
// or resumed inside a user tap, so `unlockAudio` is called from the tap that starts a rest.

let context: AudioContext | null = null

export const unlockAudio = (): void => {
  try {
    if (typeof AudioContext === 'undefined') return
    context ??= new AudioContext()
    // WebKit reports 'interrupted' after a lock, a call or an app switch, not only 'suspended'.
    if (context.state !== 'running') void context.resume()
  } catch (error) {
    logger.warn('audio', error)
    /* audio unavailable */
  }
}

export const beep = (): void => {
  try {
    if (!context) return
    if (context.state !== 'running') void context.resume()
    const start = context.currentTime
    for (const offset of [0, 0.2]) {
      const osc = context.createOscillator()
      const gain = context.createGain()
      osc.frequency.value = 880
      gain.gain.value = 0.2
      osc.connect(gain)
      gain.connect(context.destination)
      osc.start(start + offset)
      osc.stop(start + offset + 0.12)
    }
  } catch (error) {
    logger.warn('audio', error)
    /* audio unavailable */
  }
}

/** Tests only. */
export const resetAudio = (): void => {
  context = null
}
