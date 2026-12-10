import { useCallback, useState } from 'preact/hooks'
import { readJson, removeKey, writeJson } from '../utils/storage'

/** The localStorage key of one person's onboarding draft: the person is part of the key. */
export const draftKey = (userId: string): string => `spotter_onboarding_draft:${userId}`

/**
 * A draft kept in `localStorage` through `utils/storage.ts`. With no key (nobody signed in, or a
 * form that is not a draft) it reads and writes nothing. The stored value is read once, on the
 * first render; `guard` rejects anything that is not a draft of this version for this person.
 */
export const useDraft = <T>(
  key: string | null,
  guard: (value: unknown) => value is T,
): { initial: T | null; save: (value: T) => void; clear: () => void } => {
  const [initial] = useState<T | null>(() => (key ? readJson(key, guard) : null))
  const save = useCallback(
    (value: T): void => {
      if (key) writeJson(key, value)
    },
    [key],
  )
  const clear = useCallback((): void => {
    if (key) removeKey(key)
  }, [key])
  return { initial, save, clear }
}
