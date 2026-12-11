import { cleanup, renderHook } from '@testing-library/preact'
import { afterEach, describe, expect, it } from 'vitest'
import { USER_ID_KEY, unitKey } from '../utils/userData'
import { useWeightUnitState } from './useWeightUnit'

afterEach(() => {
  cleanup()
  localStorage.clear()
})

describe('useWeightUnitState', () => {
  it("starts from the owner's unit, and a change of person (sign-out does not reload) starts from theirs, else kg", () => {
    localStorage.setItem(USER_ID_KEY, 'a')
    localStorage.setItem(unitKey('a'), JSON.stringify('lb'))
    localStorage.setItem(unitKey('c'), JSON.stringify('lb'))
    const start: { id: string | null } = { id: null }
    const { result, rerender } = renderHook(
      ({ id }: { id: string | null }) => useWeightUnitState(id, false),
      { initialProps: start },
    )
    const seen = [result.current.unit]
    for (const id of ['a', null, 'b', 'c']) {
      rerender({ id })
      seen.push(result.current.unit)
    }
    expect(seen).toEqual(['lb', 'lb', 'kg', 'kg', 'lb'])
  })
})
