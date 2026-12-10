import { createHash } from 'node:crypto'
import { DEFAULT_OPERATOR, type Operator } from './src/operatorFacts.ts'

// The deployment facts the privacy notice states, read at build time from the `operator` object of
// `instance/spotter.config.json`. Pure parsing, so a node test can run it. Every key is optional: a key left
// out keeps the template's fact (`DEFAULT_OPERATOR`).

export interface OperatorConfig {
  facts: Operator
  /** The month (`YYYY-MM`) the operator last changed a fact people must accept again; '' when never. */
  noticeVersion: string
}

const NAME_MAX = 40
const DESCRIPTION_MAX = 160
const MAX_RETENTION_DAYS = 3650
// The same rule as a brand name: the text is shown on a page.
const UNSAFE = /[<>&"]/
const hasControlCharacter = (text: string): boolean => [...text].some((c) => c.charCodeAt(0) < 32)
// What `accept_terms` stores: a month, compared as text (db/migrations/007_terms.sql).
const VERSION = /^\d{4}-(0[1-9]|1[0-2])$/
const ROOT_KEYS = [
  'description',
  'model',
  'hosting',
  'database',
  'mailProvider',
  'backups',
  'noticeVersion',
  'noticeDigest',
]

function section(raw: unknown, path: string, keys: readonly string[]): Record<string, unknown> {
  if (raw === undefined) return {}
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    throw new Error(`instance config: "${path}" must be an object`)
  }
  const fields = raw as Record<string, unknown>
  for (const key of Object.keys(fields)) {
    if (!keys.includes(key)) throw new Error(`instance config: unknown key "${path}.${key}"`)
  }
  return fields
}

/** A text fact, or `fallback` when the key is absent. `allowEmpty` is for a fact that may be switched off with "". */
function text(value: unknown, path: string, fallback: string, max: number, allowEmpty = false) {
  if (value === undefined) return fallback
  if (typeof value !== 'string' || (!allowEmpty && value.trim() === '')) {
    throw new Error(`instance config: ${path} must be ${allowEmpty ? 'a' : 'a non-empty'} string`)
  }
  const out = value.trim()
  if (out.length > max) throw new Error(`instance config: ${path} is longer than ${max} characters`)
  if (UNSAFE.test(out) || hasControlCharacter(out))
    throw new Error(`instance config: ${path} must not contain < > & " or control characters`)
  return out
}

/** A short fingerprint of the facts: it changes when any fact does. */
const factsDigest = (facts: Operator): string =>
  createHash('sha256').update(JSON.stringify(facts)).digest('hex').slice(0, 8)

/** Checks the `operator` object of a parsed config; throws a message that names the field. */
export function parseOperator(raw: unknown): OperatorConfig {
  const root = section(raw, 'operator', ROOT_KEYS)
  const model = section(root.model, 'operator.model', ['company', 'product'])
  const backups = section(root.backups, 'operator.backups', ['enabled', 'retentionDays'])
  const d = DEFAULT_OPERATOR

  const description = text(root.description, 'operator.description', d.description, DESCRIPTION_MAX)
  if (description.endsWith('.')) {
    throw new Error(
      'instance config: operator.description completes a sentence and must not end with a full stop',
    )
  }
  const enabled = backups.enabled ?? d.backups.enabled
  if (typeof enabled !== 'boolean') {
    throw new Error('instance config: operator.backups.enabled must be true or false')
  }
  const retentionDays = backups.retentionDays ?? d.backups.retentionDays
  if (
    typeof retentionDays !== 'number' ||
    !Number.isInteger(retentionDays) ||
    retentionDays < 1 ||
    retentionDays > MAX_RETENTION_DAYS
  ) {
    throw new Error(
      `instance config: operator.backups.retentionDays must be a whole number from 1 to ${MAX_RETENTION_DAYS}`,
    )
  }
  // The same key order as `DEFAULT_OPERATOR`, so equal facts give an equal digest.
  const facts: Operator = {
    description,
    model: {
      company: text(model.company, 'operator.model.company', d.model.company, NAME_MAX),
      // A named company with no product says only the company; the template's product belongs to its company.
      product: text(
        model.product,
        'operator.model.product',
        model.company === undefined ? d.model.product : '',
        NAME_MAX,
        true,
      ),
    },
    hosting: text(root.hosting, 'operator.hosting', d.hosting, NAME_MAX),
    database: text(root.database, 'operator.database', d.database, NAME_MAX),
    mailProvider: text(root.mailProvider, 'operator.mailProvider', d.mailProvider, NAME_MAX, true),
    backups: { enabled, retentionDays },
  }

  const { noticeVersion, noticeDigest } = root
  if (
    noticeVersion !== undefined &&
    (typeof noticeVersion !== 'string' || !VERSION.test(noticeVersion))
  ) {
    throw new Error('instance config: operator.noticeVersion must be a month like 2027-03')
  }
  // People accepted the notice with the facts it stated. Facts that differ from the template's, or from the ones
  // recorded beside the version, stop the build until the operator moves the version (everyone is asked again)
  // and records the new fingerprint. The same question `termsText.test.tsx` asks of the template's own wording.
  const digest = factsDigest(facts)
  const changed =
    noticeDigest === undefined ? digest !== factsDigest(DEFAULT_OPERATOR) : noticeDigest !== digest
  if (changed || (noticeDigest !== undefined && noticeVersion === undefined)) {
    throw new Error(
      `instance config: the operator facts changed, so people must accept the privacy notice again: set operator.noticeVersion to this month as YYYY-MM (a later month when this one is already in use) and operator.noticeDigest to "${digest}"`,
    )
  }
  return { facts, noticeVersion: noticeVersion ?? '' }
}
