import { createContext } from 'preact'
import { useCallback, useContext, useEffect, useMemo, useState } from 'preact/hooks'
import { logger } from '../logger'
import type { WeightUnit } from '../utils/units'
import { rememberedUnit } from '../utils/userData'

/** The person's weight unit, and the one way to change it: saved on the server first, then shown. */
export interface WeightUnitState {
  unit: WeightUnit
  /** Resolves true once the server holds `unit`; false (and nothing changes) when it could not be saved. */
  setUnit: (unit: WeightUnit) => Promise<boolean>
}

const remembered = (): WeightUnit => {
  try {
    return rememberedUnit(localStorage)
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
 */
export const useWeightUnitState = (userId: string | null, enrolled: boolean): WeightUnitState => {
  const [unit, setUnitState] = useState<WeightUnit>(remembered)
  useEffect(() => {
    if (!userId || !enrolled) return
    let live = true
    import('../clientOps')
      .then((m) => m.syncWeightUnit(userId))
      .then((server) => {
        if (live && server) setUnitState(server)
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
      if (saved) setUnitState(next)
      return saved
    },
    [userId],
  )
  return useMemo(() => ({ unit, setUnit }), [unit, setUnit])
}
