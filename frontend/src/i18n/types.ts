/**
 * The shape another language's dictionary must have, from the English one: each text becomes `string`, each
 * function keeps its parameters and return type, nested objects follow the same rule, and a list declared
 * `as const` keeps its length (twelve months stay twelve). On its own, `Messages` refuses a missing key, a message
 * with other parameter types or a list of another length; TypeScript still lets a function with FEWER parameters
 * through, which `SameArity` refuses. `area()` in parity.test.ts applies both, plus a check for extra keys
 * (docs/i18n.md).
 */
export type Messages<T> = T extends string
  ? string
  : T extends (...args: infer A) => infer R
    ? (...args: A) => R
    : T extends object
      ? { [K in keyof T]: Messages<T[K]> }
      : T

/**
 * The translation `T`, with `never` at each function message (also inside objects) whose parameter count differs
 * from its English one in `E`: `T & SameArity<E, T>` then fails to compile there.
 */
export type SameArity<E, T> = E extends (...args: infer EA) => unknown
  ? T extends (...args: infer TA) => unknown
    ? [TA['length']] extends [EA['length']]
      ? [EA['length']] extends [TA['length']]
        ? T
        : never
      : never
    : never
  : E extends string
    ? T
    : E extends object
      ? { [K in keyof T]: K extends keyof E ? SameArity<E[K], T[K]> : never }
      : T
