// The privacy notice carries the medical disclaimer and names its processors.

import { cleanup, render } from '@testing-library/preact'
import { afterEach, describe, expect, it } from 'vitest'
import { googleSignInOn } from '../googleSignInOn'
import * as account from '../i18n/en/account'
import { DELETION_RETENTION, operator } from '../operator'
import { DEFAULT_OPERATOR, type Operator } from '../operatorFacts'

const privacySections = (op: Operator, google = googleSignInOn()) => account.sections(op, google)
const PRIVACY_SECTIONS = privacySections(operator)

afterEach(cleanup)

describe('the privacy text', () => {
  const text = PRIVACY_SECTIONS.flatMap((s) => [s.title, ...s.body]).join('\n')
  it('names every processor, backups, export, deletion and the medical disclaimer', () => {
    for (const word of [
      'Supabase',
      'Netlify',
      'Anthropic',
      'Google',
      'YouTube',
      'backups',
      'Export my data',
      'Delete my account',
      'not medical advice',
    ]) {
      expect(text, word).toContain(word)
    }
  })
  it("states the operator's facts from the instance config: another model company replaces the template's, and no backup is promised when there is none", () => {
    const textOf = (op: Operator): string =>
      privacySections(op)
        .flatMap((s) => s.body)
        .join('\n')
    const own = textOf({
      ...DEFAULT_OPERATOR,
      model: { company: 'Mistral AI', product: '' },
      mailProvider: 'Resend',
      backups: { enabled: false, retentionDays: 30 },
    })
    expect(own).toContain('Mistral AI runs the AI model that writes your block')
    expect(own).not.toContain('Anthropic')
    expect(own).toContain('sent through Resend')
    expect(own).not.toMatch(/weekly backup|owner's backup/)
    expect(own).toContain('Supabase keeps its own backups')

    const noGoogle = privacySections(DEFAULT_OPERATOR, false).flatMap((s) => s.body)
    expect(noGoogle.join('\n'), 'a build without Google sign-in').not.toContain('Google')

    const kept = textOf({ ...DEFAULT_OPERATOR, backups: { enabled: true, retentionDays: 14 } })
    expect(kept).toContain('an encrypted weekly backup for 14 days')
    expect(kept).toContain("in the owner's backup, for up to 14 days")
  })
  it('the backup sentence is one constant: in the notice and in the delete sheet', async () => {
    expect(text).toContain(DELETION_RETENTION)
    const { AccountData } = await import('./AccountData')
    const view = render(
      <AccountData
        mode="delete"
        onSignOut={() => {}}
        onFailure={() => false}
        onImported={() => {}}
        onClose={() => {}}
      />,
    )
    expect(view.container.textContent).toContain(DELETION_RETENTION)
  })
  it('hard-codes no email address (the contact comes from VITE_SUPPORT_EMAIL)', () => {
    expect(text).not.toMatch(/[\w.+-]+@[\w-]+\.[\w.]+/)
  })
})
