// The version of the terms a person accepts. The words themselves live in `i18n/en/` (`privacy.ts` for the
// notice, `terms.ts` for the gate, `common.ts` for the disclaimer).

/**
 * The version of the template's own notice text and disclaimer. Change it when the text changes in a way
 * people must see again, or when a default operator fact changes: everyone is asked once more (the server
 * keeps the version each person accepted, `accept_terms`). A month, `YYYY-MM`.
 */
const TEMPLATE_TERMS_VERSION = '2027-01'

/**
 * The version a build asks people to accept: the template's month, plus `.<digest>` when the deployment's
 * operator facts differ from the template's (the digest names those facts, frontend/operator-config.ts).
 */
export const termsVersionFor = (factsDigest: string): string =>
  factsDigest ? `${TEMPLATE_TERMS_VERSION}.${factsDigest}` : TEMPLATE_TERMS_VERSION

// Injected by Vite (`define` in vite.config.ts) from the instance config; absent under node:test and Vitest.
declare const __NOTICE_DIGEST__: string | undefined

/** The version a person accepts in this build. */
export const TERMS_VERSION = termsVersionFor(
  typeof __NOTICE_DIGEST__ === 'undefined' ? '' : __NOTICE_DIGEST__,
)

const MONTH = 7 // the length of `YYYY-MM`

/**
 * Whether a person must accept `current`. Yes when they accepted nothing, an earlier month, or the same month
 * with other facts (any difference: a digest has no order). No when the stored month is LATER: that is a newer
 * build's acceptance seen by a stale one, and the server would refuse to go back (`older_version`).
 */
export const termsOutdated = (stored: string | undefined, current: string): boolean =>
  !stored ||
  stored.slice(0, MONTH) < current.slice(0, MONTH) ||
  (stored.slice(0, MONTH) === current.slice(0, MONTH) && stored !== current)
