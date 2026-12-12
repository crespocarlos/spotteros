import { cleanup, fireEvent, render, screen } from '@testing-library/preact'
import { afterEach, describe, expect, it } from 'vitest'
import { PlanTab } from './components/PlanTab'
import { SettingsSheet } from './components/SettingsSheet'
import { WorkoutHeader } from './components/WorkoutHeader'
import { resetEntries } from './nav'
import { installFakeHistory } from './testing/fakeHistory'
import type { Schedule } from './types'
import { localToday } from './utils/dates'

afterEach(() => {
  cleanup()
  resetEntries()
})

const schedule: Schedule = {
  title: 'Workout 7',
  from_date: '2026-01-01',
  to_date: '2026-01-28',
  coach_note: 'Keep your form clean.',
  days: [
    { title: 'Upper A', exercises: [{ name: 'Bench', prescription: '4 / 8', rest: '90s' }] },
    { title: 'Lower A', exercises: [{ name: 'Squat', prescription: '4 / 6 to 8', rest: '2m' }] },
  ],
}
const noop = (): void => {}

// Words the app does not use: a vendor name, and older names for a block. JSX text is enforced by Biome
// `noJsxLiterals` and `i18n/jsxText.test.ts`; other .ts text keeps to the dictionaries by convention. Scanned here, every
// language. The admin page's description, for the people who run the deployment, is the one message that names the
// database's console (docs/admin.md), so only the old terms are checked there.
const FORBIDDEN = /supabase|programme/i
const OLD_TERMS = /programme/i
const OPERATOR_ONLY = new Set(['account.description'])

const dictionaries = import.meta.glob<Record<string, unknown>>('./i18n/*/*.ts', { eager: true })

/** Every text of a message with its path: a function message by its source, so every branch and template is read. */
function texts(value: unknown, path: string): [string, string][] {
  if (typeof value === 'string') return [[path, value]]
  if (typeof value === 'function') return [[path, String(value)]]
  if (Array.isArray(value)) return value.flatMap((item, i) => texts(item, `${path}[${i}]`))
  if (typeof value === 'object' && value !== null)
    return Object.entries(value).flatMap(([key, item]) => texts(item, `${path}.${key}`))
  return []
}

describe('the words on every screen', () => {
  it('no dictionary message has a vendor name or an old term', () => {
    const files = Object.entries(dictionaries).filter(([file]) => !file.endsWith('.test.ts'))
    expect(files.length).toBeGreaterThan(0)
    const found: string[] = []
    for (const [file, messages] of files) {
      const area = (file.split('/').at(-1) ?? '').replace(/\.ts$/, '')
      for (const [key, value] of Object.entries(messages)) {
        const rule = OPERATOR_ONLY.has(`${area}.${key}`) ? OLD_TERMS : FORBIDDEN
        for (const [path, text] of texts(value, key))
          if (rule.test(text)) found.push(`${file} ${path}: ${text}`)
      }
    }
    expect(found).toEqual([])
  })

  it('the open help list, the open exercise previews and the glossary use one term each', () => {
    installFakeHistory()
    render(
      <SettingsSheet
        name="Ana"
        email="a@b.c"
        version="1.0.0"
        onPreferences={noop}
        onPrivacy={noop}
        onAdmin={noop}
        onAccount={noop}
        onExcluded={noop}
        onSignOut={noop}
      />,
    )
    fireEvent.click(screen.getByRole('button', { name: 'Help and glossary' }))
    for (const term of ['Block', 'Workout', 'Exercise', 'Set']) {
      expect(screen.getByText(term, { selector: 'dt' })).toBeTruthy()
    }
  })

  it('the stored block title is shown as a block, never as a workout', () => {
    installFakeHistory()
    const { container } = render(
      <>
        <WorkoutHeader schedule={schedule} />
        <PlanTab
          schedule={schedule}
          activeDay={null}
          startDisabled={false}
          nextBlockLate={false}
          weekDay={localToday()}
          onStartDay={noop}
        />
      </>,
    )
    expect(container.textContent).toContain('Block 7')
    expect(container.textContent).not.toContain('Workout 7')
  })
})
