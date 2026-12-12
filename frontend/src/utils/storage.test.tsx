import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { isRecord } from '../../../lib/util/record.ts'
import { readJson, removeKey, writeJson } from './storage'

const isNumber = (v: unknown): v is number => typeof v === 'number'

// The logger remembers what it warned about for the whole file: each test uses keys or failures of its own.
let warn: ReturnType<typeof vi.spyOn>
beforeEach(() => {
  localStorage.clear()
  warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
})
afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('storage helpers', () => {
  it('round-trips a value and accepts only what the guard accepts', () => {
    writeJson('k', { a: 1 })
    expect(readJson('k', isRecord)).toEqual({ a: 1 })
    expect(readJson('k', isNumber)).toBeNull()
    removeKey('k')
    expect(readJson('k', isRecord)).toBeNull()
    expect(warn).not.toHaveBeenCalled() // a missing key or a wrong shape is not a failure
  })

  it('answers null for broken JSON and warns once per key', () => {
    localStorage.setItem('k', '{nope')
    expect(readJson('k', isRecord)).toBeNull()
    expect(readJson('k', isRecord)).toBeNull()
    expect(warn).toHaveBeenCalledTimes(1)
    localStorage.setItem('other', '{nope')
    readJson('other', isRecord)
    expect(warn).toHaveBeenCalledTimes(2)
  })

  it('never throws when the store is unavailable, and warns once per key and action', () => {
    const fail = (): never => {
      throw new Error('blocked')
    }
    vi.stubGlobal('localStorage', { getItem: fail, setItem: fail, removeItem: fail })
    expect(readJson('k', isRecord)).toBeNull()
    writeJson('k', 1)
    removeKey('k')
    writeJson('k', 2)
    expect(warn).toHaveBeenCalledTimes(3)
    removeKey('z')
    expect(warn).toHaveBeenCalledTimes(4)
  })
})
