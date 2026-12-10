// The privacy notice and the terms the gate shows are a promise the person accepted at TERMS_VERSION. When
// their words change, either TERMS_VERSION moves (everyone accepts again) or the owner decides on purpose
// that it need not (a typo), and records the new hash here. The test cannot tell which: it only makes sure
// the question is asked.
import { describe, expect, it } from 'vitest'
import {
  DELETION_RETENTION,
  DISCLAIMER,
  MAIL_PROVIDER,
  TERMS_LABEL,
  TERMS_VERSION,
} from './constants/copy'
import { PRIVACY_SECTIONS, PRIVACY_UPDATED } from './content/privacy'

/**
 * The hash of the text below at the version recorded next to it. The test build's brand is "Spotter"
 * (vitest.config.ts), so the hash covers the template's wording; a deployment's own name changes no word
 * of the notice (the name only fills the same sentences), so it needs no version bump.
 */
const RECORDED = {
  version: '2026-12',
  hash: '8daa7a32a99858ca6d1734f46653b16f9fb56a438958ef58b0c441e7a8c731df',
}

const termsText = (): string =>
  [
    PRIVACY_UPDATED,
    ...PRIVACY_SECTIONS.flatMap((s) => [s.title, ...s.body]),
    DELETION_RETENTION,
    MAIL_PROVIDER,
    DISCLAIMER,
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
