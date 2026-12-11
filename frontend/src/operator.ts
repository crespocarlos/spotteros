import * as privacy from './i18n/en/privacy'
import type { Operator } from './operatorFacts'

/**
 * This deployment's operator facts, baked in at build time from the `operator` object of
 * `instance/spotter.config.json` (`define` in vite.config.ts; the component tests get the template's facts from
 * vitest.config.ts). Only lazy chunks import it (`frontend/lazy-chunks.json`), and the node:test suites never
 * do: they use `operatorFacts.ts`, which needs no build.
 */
declare const __OPERATOR__: Operator

export const operator: Operator = __OPERATOR__

/** The backup sentence of this deployment, in the privacy notice and the delete sheet. */
export const DELETION_RETENTION = privacy.deletionRetention(operator)
