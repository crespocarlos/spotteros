/**
 * The shape another language's dictionary must have, from the English one: each text becomes `string`, each
 * function keeps its parameters and return type, and nested objects and lists follow the same rule.
 * `const pt: Messages<typeof en> = { ... }` then fails typecheck on a missing key, an extra key or a message
 * with other parameters (docs/i18n.md).
 */
export type Messages<T> = T extends string
  ? string
  : T extends (...args: infer A) => infer R
    ? (...args: A) => R
    : T extends object
      ? { [K in keyof T]: Messages<T[K]> }
      : T
