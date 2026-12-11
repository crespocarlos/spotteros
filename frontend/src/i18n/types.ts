/**
 * The shape another language's dictionary must have, from the English one: each text becomes `string`, each
 * function keeps its parameters and return type, nested objects follow the same rule, and a list declared
 * `as const` keeps its length (twelve months stay twelve). On its own, `Messages` refuses a missing key, a message
 * with other parameter types or a list of another length; TypeScript still lets a function with FEWER parameters
 * through, which `SameArity` refuses. `ParityCheck` applies both, plus a check for extra keys (docs/i18n.md).
 */
type Messages<T> = T extends string
  ? string
  : T extends (...args: infer A) => infer R
    ? (...args: A) => R
    : T extends object
      ? { [K in keyof T]: Messages<T[K]> }
      : T

/**
 * The translation `T`, with `never` at each function message (also inside objects) whose parameter count differs
 * from its English one in `E`: a translation then fails `ParityCheck` there.
 */
type SameArity<E, T> = E extends (...args: infer EA) => unknown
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

/**
 * A constraint on `T` (the translation) from English (`E`): `never` at each message of another parameter count
 * (`SameArity`) and at each key English does not have. Mapped types, so `T` may name itself in its constraint.
 */
type Strict<E, T> = { [K in keyof E]: K extends keyof T ? SameArity<E[K], T[K]> : unknown } & {
  [K in Exclude<keyof T, keyof E>]: never
}

/**
 * A translated area file checked against its English one, where the translation lives. Every non-English area
 * file ends with
 *
 *   import type * as en from '../en/<area>.ts'
 *   import type * as self from './<area>.ts'
 *   export type Parity = ParityCheck<typeof en, typeof self>
 *
 * and `typeof self` must satisfy the constraint, so `tsc` reports at that line a missing message, an extra one, a
 * message with other parameters (types or count), or an `as const` list of another length. Type-only: no code.
 */
export type ParityCheck<E, T extends Messages<E> & Strict<E, T>> = T
