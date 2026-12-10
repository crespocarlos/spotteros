// The one place the app touches `localStorage` for its own JSON. Every call is guarded: a private
// window, a full disk or a blocked store answers with "nothing there" instead of throwing, and the
// first failure per key is reported once with `console.warn` so it is not silent.

const warned = new Set<string>()

const report = (key: string, action: string, error: unknown): void => {
  if (warned.has(key)) return
  warned.add(key)
  console.warn(`Storage ${action} failed for "${key}"`, error)
}

/** The stored value when it parses and `guard` accepts it; otherwise null (a missing key is not a failure). */
export const readJson = <T>(key: string, guard: (value: unknown) => value is T): T | null => {
  try {
    const raw = localStorage.getItem(key)
    if (raw === null) return null
    const value: unknown = JSON.parse(raw)
    return guard(value) ? value : null
  } catch (error) {
    report(key, 'read', error)
    return null
  }
}

export const writeJson = (key: string, value: unknown): void => {
  try {
    localStorage.setItem(key, JSON.stringify(value))
  } catch (error) {
    report(key, 'write', error)
  }
}

export const removeKey = (key: string): void => {
  try {
    localStorage.removeItem(key)
  } catch (error) {
    report(key, 'remove', error)
  }
}

export const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

/** Tests only: forget which keys were already reported. */
export const resetStorageWarnings = (): void => warned.clear()
