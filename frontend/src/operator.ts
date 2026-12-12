import * as account from './i18n/en/account'
import type { Operator } from './operatorFacts'

/**
 * This deployment's operator facts, baked in at build time from the `operator` object of
 * `instance/spotter.config.json` (`define` in vite.config.ts; the component tests get the template's facts from
 * vitest.config.ts). The node:test suites never import it: they use `operatorFacts.ts`, which needs no build.
 */
declare const __OPERATOR__: Operator

export const operator: Operator = __OPERATOR__

/** The backup sentence of this deployment, in the privacy notice and the delete sheet. */
export const DELETION_RETENTION = account.deletionRetention(operator)
