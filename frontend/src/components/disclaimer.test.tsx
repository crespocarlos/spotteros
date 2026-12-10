// The medical disclaimer stands beside every note the coach wrote, and the privacy notice names its processors.

import { cleanup, render, screen } from '@testing-library/preact'
import { afterEach, describe, expect, it } from 'vitest'
import { COACH_DISCLAIMER, DELETION_RETENTION } from '../constants/copy'
import { PRIVACY_SECTIONS } from '../content/privacy'
import type { Schedule } from '../types'
import { CoachBrief } from './CoachBriefSheet'
import { PlanTab } from './PlanTab'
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
  it('Plan note, what-changed card (Today) and the day brief each carry it', () => {
    render(
      <PlanTab schedule={schedule} activeDay={null} startDisabled={false} onStartDay={() => {}} />,
    )
    expect(screen.getByText(COACH_DISCLAIMER)).toBeTruthy()
    cleanup()
    render(<WhatChangedCard schedule={schedule} readOnly={false} />)
    expect(screen.getByText(COACH_DISCLAIMER)).toBeTruthy()
    cleanup()
    render(<CoachBrief day={day} onClose={() => {}} />)
    expect(screen.getByText(COACH_DISCLAIMER)).toBeTruthy()
  })

  it('a plan with no coach note shows no stray disclaimer', () => {
    const { coach_note: _drop, ...bare } = schedule
    render(<PlanTab schedule={bare} activeDay={null} startDisabled={false} onStartDay={() => {}} />)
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
    expect(text).toContain('an encrypted weekly backup for 30 days')
  })
  it('the backup sentence is one constant: in the notice and in the delete sheet (the checklist is copyDocs.test.ts)', async () => {
    expect(text).toContain(DELETION_RETENTION)
    const { AccountData } = await import('./AccountData')
    const view = render(
      <AccountData mode="delete" onSignOut={() => {}} onFailure={() => false} onClose={() => {}} />,
    )
    expect(view.container.textContent).toContain(DELETION_RETENTION)
  })
  it('says the app may send error reports, with what they hold and what they never hold', () => {
    expect(text).toMatch(
      /error report: the screen you were on, the kind of error and the app version, never anything you typed/,
    )
  })
  it('names the mail provider only when one is set', () => {
    expect(text).not.toMatch(/sign-in email is sent through/)
  })
  it('hard-codes no email address (the contact comes from VITE_SUPPORT_EMAIL)', () => {
    expect(text).not.toMatch(/[\w.+-]+@[\w-]+\.[\w.]+/)
  })
})
