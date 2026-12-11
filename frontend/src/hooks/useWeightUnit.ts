import { createContext } from 'preact'
import { useCallback, useContext, useEffect, useMemo, useRef, useState } from 'preact/hooks'
import { logger } from '../logger'
import type { WeightUnit } from '../utils/units'
import { rememberedUnit } from '../utils/userData'

/** The person's weight unit, and the one way to change it: saved on the server first, then shown. */
export interface WeightUnitState {
  unit: WeightUnit
  /** Resolves true once the server holds `unit`; false (and nothing changes) when it could not be saved. */
  setUnit: (unit: WeightUnit) => Promise<boolean>
}

/** The unit remembered for `userId`; with no argument, for the device's owner. */
const remembered = (userId?: string | null): WeightUnit => {
  try {
    return rememberedUnit(localStorage, userId)
  } catch (error) {
    logger.warn('weight-unit', error)
    return 'kg'
  }
}

/** Kilograms, and no way to change them, outside the provider (component tests). */
export const WeightUnitContext = createContext<WeightUnitState>({
  unit: 'kg',
  setUnit: () => Promise.resolve(false),
})

/** The unit every weight on screen is shown and typed in. */
export const useWeightUnit = (): WeightUnit => useContext(WeightUnitContext).unit

/**
 * The provider's value, held once at the root: the unit remembered on this device first (so the first render
 * already shows it), then the server's once the person is enrolled. The calls are in the lazy `clientOps` chunk.
 * A change of person (sign-out does not reload the page) starts again from that person's remembered unit, kg
 * when they have none or nobody is signed in. A unit the person saves wins over a startup read still in flight.
 */
export const useWeightUnitState = (userId: string | null, enrolled: boolean): WeightUnitState => {
  const [unit, setUnitState] = useState<WeightUnit>(() => remembered())
  const [shownFor, setShownFor] = useState(userId)
  // Set once this person saved a unit: a startup read that answers later must not undo it.
  const chosen = useRef(false)
  if (shownFor !== userId) {
    setShownFor(userId)
    setUnitState(remembered(userId))
    chosen.current = false
  }
  useEffect(() => {
    if (!userId || !enrolled) return
    let live = true
    const stale = (): boolean => !live || chosen.current
    import('../clientOps')
      .then((m) => m.syncWeightUnit(userId, stale))
      .then((server) => {
        if (server && !stale()) setUnitState(server)
      })
      .catch((e) => logger.warn('weight-unit', e))
    return () => {
      live = false
    }
  }, [userId, enrolled])
  const setUnit = useCallback(
    async (next: WeightUnit): Promise<boolean> => {
      if (!userId) return false
      const saved = await import('../clientOps').then((m) => m.saveWeightUnit(userId, next))
      if (saved) {
        chosen.current = true
        setUnitState(next)
      }
      return saved
    },
    [userId],
  )
  return useMemo(() => ({ unit, setUnit }), [unit, setUnit])
}
