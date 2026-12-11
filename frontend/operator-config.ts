import { createHash } from 'node:crypto'
import { DEFAULT_OPERATOR, type Operator } from './src/operatorFacts.ts'

// The deployment facts the privacy notice states, read at build time from the `operator` object of
// `instance/spotter.config.json`. Pure parsing, so a node test can run it. Every key is optional: a key left
// out keeps the template's fact (`DEFAULT_OPERATOR`).

export interface OperatorConfig {
  facts: Operator
}

const NAME_MAX = 40
const DESCRIPTION_MAX = 160
const MAX_RETENTION_DAYS = 3650
// The same rule as a brand name: the text is shown on a page.
const UNSAFE = /[<>&"]/
const hasControlCharacter = (text: string): boolean => [...text].some((c) => c.charCodeAt(0) < 32)
const ROOT_KEYS = ['description', 'model', 'hosting', 'database', 'mailProvider', 'backups']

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

type Printed = Record<string, string | number | boolean>

/** The facts the notice prints, by config key. The retention days are printed only with the operator's own backup. */
export const printedFacts = (op: Operator): Printed => ({
  description: op.description,
  'model.company': op.model.company,
  'model.product': op.model.product,
  hosting: op.hosting,
  database: op.database,
  mailProvider: op.mailProvider,
  'backups.enabled': op.backups.enabled,
  ...(op.backups.enabled ? { 'backups.retentionDays': op.backups.retentionDays } : {}),
})

/**
 * The fingerprint of what a notice says differently from the template's: the first 8 hex digits of the SHA-256 of
 * the printed facts that differ from `defaults`, sorted by key. '' when none differs. Only differing facts count,
 * so a key the template adds later (with a default every deployment then has) changes no deployment's digest; a
 * changed DEFAULT does, and needs a `TEMPLATE_TERMS_VERSION` bump (docs/customization-surface.md).
 */
export function factsDigest(printed: Printed, defaults: Printed): string {
  const differing = Object.keys(printed)
    .filter((key) => printed[key] !== defaults[key])
    .sort()
    .map((key) => [key, printed[key]])
  if (differing.length === 0) return ''
  return createHash('sha256').update(JSON.stringify(differing)).digest('hex').slice(0, 8)
}

/**
 * The digest in a build's terms version, its one owner: the printed operator facts, plus Google sign-in, which the
 * notice names only when the build has a client id (`VITE_GOOGLE_CLIENT_ID`). People accepted the notice with the
 * facts it stated, so a changed fact, or switching Google on or off, asks everyone again with nothing to set. '' for
 * the template's facts with Google on. The notice's language counts the same way: an English build keeps the
 * version it had, a build in another language (`language` of the instance config) gets its own digest, so the
 * people who accepted the English words are asked again in theirs.
 */
export const noticeDigest = (facts: Operator, googleSignIn: boolean, language: string): string =>
  factsDigest(
    { ...printedFacts(facts), googleSignIn, language },
    { ...printedFacts(DEFAULT_OPERATOR), googleSignIn: true, language: 'en' },
  )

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

  // The terms version's digest is `noticeDigest(facts, googleSignIn, language)`, made by the build (vite.config.ts).
  return { facts }
}
