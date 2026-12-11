import type { JSX } from 'preact'
import { useEffect, useState } from 'preact/hooks'
import { data } from '../data'
import { logger } from '../logger'
import { type AccountMode, SHEET_TITLE_ID } from '../sheets'
import { Collapsible } from '../ui/Collapsible'
import { ListRow } from '../ui/ListRow'
import { lazyComponent } from '../utils/lazyComponent'

/** The weight unit control and its form pieces are a chunk of their own, loaded when Settings opens. */
const WeightUnit = lazyComponent(
  () => import('./WeightUnitField').then((m) => m.WeightUnitField),
  () => <p class="min-h-11 text-sm text-text-muted">Loading…</p>,
)

/** Who is an admin, by email, for this page load: Settings opens often and the answer rarely changes. */
const adminAnswers = new Map<string, boolean>()

interface SettingsSheetProps {
  name: string
  email: string
  version: string
  onPreferences: () => void
  onPrivacy: () => void
  onAdmin: () => void
  onAccount: (mode: AccountMode) => void
  onExcluded: () => void
  onSignOut: () => void
}

/** One term per concept, the same words the screens use. */
const GLOSSARY: [term: string, meaning: string][] = [
  [
    'Block',
    'Your workouts for a few weeks, ending in a lighter week. A new block is made when it ends.',
  ],
  ['Workout', 'One training day of the block: a list of exercises you do in one visit.'],
  ['Exercise', 'One movement in a workout, such as a squat or a row.'],
  ['Set', 'A group of repetitions done without a break.'],
  ['Sets × reps', '"3 × 8" means 3 sets of 8 repetitions each.'],
  ['Effort', 'How hard a workout felt, from 1 (easy) to 5 (max). It shapes your next block.'],
  ['Rest', 'The pause between sets. The timer starts when you complete an exercise.'],
]

/** The content of the `settings` sheet slot. */
export const SettingsSheet = ({
  name,
  email,
  version,
  onPreferences,
  onPrivacy,
  onAdmin,
  onAccount,
  onExcluded,
  onSignOut,
}: SettingsSheetProps): JSX.Element => {
  const [helpOpen, setHelpOpen] = useState(false)
  // The Admin row is for the people who run the deployment: the database says who they are (one small
  // call, answered once per person per page load); the admin page itself stays a lazy chunk.
  const [isAdmin, setIsAdmin] = useState(adminAnswers.get(email) ?? false)
  useEffect(() => {
    if (adminAnswers.has(email)) return
    let live = true
    Promise.resolve()
      .then(() => data.rpc<boolean>('is_admin'))
      .then((res) => {
        if (!res.ok) return
        adminAnswers.set(email, res.data === true)
        if (live) setIsAdmin(res.data === true)
      })
      .catch((e) => logger.warn('admin-check', e))
    return () => {
      live = false
    }
  }, [email])
  return (
    <>
      <div class="mb-4 flex flex-col items-center gap-0.5 text-center">
        <h2 id={SHEET_TITLE_ID} class="text-base font-semibold text-text-primary">
          {name}
        </h2>
        <p class="text-caption text-text-muted">{email}</p>
      </div>
      <div class="mb-4">
        <WeightUnit />
      </div>
      <div class="flex flex-col gap-2">
        <ListRow label="Preferences" icon="sliders" onClick={onPreferences} />
        <ListRow label="Excluded exercises" icon="slash" onClick={onExcluded} />
        <ListRow label="Privacy" icon="lock" onClick={onPrivacy} />
        {isAdmin && <ListRow label="Admin" icon="sliders" onClick={onAdmin} />}
        <ListRow label="Export my data" icon="plan" onClick={() => onAccount('export')} />
        <ListRow label="Import workouts" icon="plan" onClick={() => onAccount('import')} />
        <ListRow
          label="Help and glossary"
          icon="help"
          expanded={helpOpen}
          controls="glossary"
          onClick={() => setHelpOpen((v) => !v)}
        />
        <Collapsible open={helpOpen} id="glossary">
          <dl class="flex flex-col gap-3 px-1 py-2 text-sm">
            {GLOSSARY.map(([term, meaning]) => (
              <div key={term}>
                <dt class="font-semibold text-text-primary">{term}</dt>
                <dd class="text-text-secondary">{meaning}</dd>
              </div>
            ))}
          </dl>
        </Collapsible>
        <ListRow label="Sign out" icon="logout" danger onClick={onSignOut} />
        <ListRow
          label="Delete my account"
          icon="close"
          danger
          onClick={() => onAccount('delete')}
        />
      </div>
      <p class="mt-4 text-center text-caption text-text-muted">Version {version}</p>
    </>
  )
}
