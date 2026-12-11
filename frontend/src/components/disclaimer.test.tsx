// The medical disclaimer stands beside every note the coach wrote, and the privacy notice names its processors.

import { cleanup, render, screen } from '@testing-library/preact'
import { afterEach, describe, expect, it } from 'vitest'
import { googleSignInOn } from '../googleSignInOn'
import * as common from '../i18n/en/common'
import * as privacy from '../i18n/en/privacy'
import { DELETION_RETENTION, operator } from '../operator'
import { DEFAULT_OPERATOR, type Operator } from '../operatorFacts'
import type { Schedule } from '../types'
import { localToday } from '../utils/dates'
import { CoachBrief } from './CoachBriefSheet'
import { PlanTab } from './PlanTab'

const COACH_DISCLAIMER = common.coachDisclaimer
const privacySections = (op: Operator, google = googleSignInOn()) => privacy.sections(op, google)
const PRIVACY_SECTIONS = privacySections(operator)

import { WhatChangedCard } from './WhatChangedCard'

afterEach(cleanup)

const day = { title: 'Upper', coach_brief: 'Heavy first.', exercises: [] }
const schedule: Schedule = {
  title: 'Workout 9',
  from_date: new Date().toISOString().slice(0, 10),
  to_date: '2099-01-01',
  coach_note: 'Keep your form clean.',
  days: [day],
  adaptations: [{ code: 'early_deload', text: 'A lighter first week.' }],
}

describe('the disclaimer beside the coach notes', () => {
  it('Plan note, what-changed card (Today) and the day brief each carry it', async () => {
    render(
      <PlanTab
        schedule={schedule}
        activeDay={null}
        startDisabled={false}
        nextBlockLate={false}
        weekDay={localToday()}
        onStartDay={() => {}}
      />,
    )
    expect(await screen.findByText(COACH_DISCLAIMER)).toBeTruthy()
    cleanup()
    render(<WhatChangedCard schedule={schedule} readOnly={false} />)
    expect(screen.getByText(COACH_DISCLAIMER)).toBeTruthy()
    cleanup()
    render(<CoachBrief day={day} onClose={() => {}} />)
    expect(screen.getByText(COACH_DISCLAIMER)).toBeTruthy()
  })

  it('a plan with no coach note or reasons shows no stray disclaimer', () => {
    // Plan's coach card shows the stored reasons too, so a bare plan has neither.
    const { coach_note: _drop, adaptations: _reasons, ...bare } = schedule
    render(
      <PlanTab
        schedule={bare}
        activeDay={null}
        startDisabled={false}
        nextBlockLate={false}
        weekDay={localToday()}
        onStartDay={() => {}}
      />,
    )
    expect(screen.queryByText(COACH_DISCLAIMER)).toBeNull()
  })
})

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
