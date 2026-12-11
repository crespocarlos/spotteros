// The privacy notice and the terms the gate shows are a promise the person accepted at TERMS_VERSION. When
// their words change, either TERMS_VERSION moves (everyone accepts again) or the owner decides on purpose
// that it need not (a typo), and records the new hash here. The test cannot tell which: it only makes sure
// the question is asked.
import { describe, expect, it } from 'vitest'
import { TERMS_VERSION } from './constants/copy'
import * as common from './i18n/en/common'
import * as privacy from './i18n/en/privacy'
import * as terms from './i18n/en/terms'
import { DEFAULT_OPERATOR, type Operator } from './operatorFacts'

const DISCLAIMER = common.disclaimer
const SCREENING_QUESTION = terms.screeningQuestion
const SCREENING_ADVICE = terms.screeningAdvice
const SCREENING_ACK = terms.screeningAck
const TERMS_LABEL = terms.label
const PRIVACY_UPDATED = privacy.updated
// The template's default: Google sign-in on (vitest.config.ts).
const privacySections = (op: Operator) => privacy.sections(op, true)

/**
 * The hash of the text below at the version recorded next to it. The test build's brand is "Spotter"
 * (vitest.config.ts) and the facts are the template's (`DEFAULT_OPERATOR`), so the hash covers the template's
 * wording and passes whatever a deployment's own config says. A deployment's name changes no word of the
 * notice; its operator facts do, and their digest is part of its TERMS_VERSION (frontend/operator-config.ts).
 */
const RECORDED = {
  version: '2027-01',
  // The health question before onboarding, and the notice's line that its answer is not kept.
  hash: '9deddd8cb3c0d2f1f5128d6f34c4d30cb8d58ae0a3e098c592d4c75886455d5d',
}

// Takes every branch the defaults skip (a mail provider, no own backup, no product name), so their wording is covered too.
const OTHER_BRANCHES: Operator = {
  ...DEFAULT_OPERATOR,
  model: { company: 'Example AI', product: '' },
  mailProvider: 'Example Mail',
  backups: { enabled: false, retentionDays: 30 },
}

const termsText = (): string =>
  [
    PRIVACY_UPDATED,
    ...[DEFAULT_OPERATOR, OTHER_BRANCHES].flatMap((op) =>
      privacySections(op).flatMap((s) => [s.title, ...s.body]),
    ),
    DISCLAIMER,
    SCREENING_QUESTION,
    SCREENING_ADVICE,
    SCREENING_ACK,
    TERMS_LABEL,
  ].join('\n')

describe('the privacy notice and the terms text', () => {
  it('match the recorded hash; a change needs a TERMS_VERSION bump or a deliberate new hash', async () => {
    const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(termsText()))
    const hash = [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, '0')).join('')
    expect(
      hash,
      `text changed: bump TERMS_VERSION or update the hash (new hash: ${hash}, version now ${TERMS_VERSION})`,
    ).toBe(RECORDED.hash)
  })

  it('records the hash for the version that is in force', () => {
    expect(RECORDED.version).toBe(TERMS_VERSION)
  })
})
