// What each sheet id shows. `SLOTS` is total: it must have a slot for every id in `SheetProps`, so
// a new sheet without one does not compile. `SheetHost` draws the slot of whatever is open.
import * as app from '../i18n/en/app'
import type { OpenSheet, SheetId, SheetProps, Slot } from '../sheets'
import { lazyComponent } from '../utils/lazyComponent'
import { AccountData } from './AccountData'
import { CoachInputsSheet, NewBlockSheet } from './BlockRequestSheet'
import { CoachBrief } from './CoachBriefSheet'
import { EffortPrompt } from './EffortPrompt'
import type { ExerciseOptionsProps } from './ExerciseOptionsSheet'
import { GuidanceSheet } from './GuidanceSheet'
import { SetEditorSheet } from './SetEditorSheet'
import { SettingsSheet } from './SettingsSheet'
import { EndWorkout, StaleWorkout } from './WorkoutPrompts'

/** About 90 percent of the screen, scrolling inside, still clearing the home indicator. */
const SCROLLING_PANEL = 'sheet-pad max-h-[90dvh] overflow-y-auto px-6 pt-4'

/** Swap, rate and never again: a chunk of its own with the calls it makes, loaded on the first "Feedback". */
const ExerciseOptions = lazyComponent<ExerciseOptionsProps>(
  () => import('./ExerciseOptionsSheet').then((m) => m.ExerciseOptionsSheet),
  () => <p class="text-sm text-text-muted">{app.loading}</p>,
)

/** The excluded exercises of Settings live in the options chunk: the same calls, rarely opened. */
const Excluded = lazyComponent<SheetProps['excludedExercises'] & { onClose: () => void }>(
  () => import('./ExerciseOptionsSheet').then((m) => m.ExcludedExercises),
  () => <p class="text-sm text-text-muted">{app.loading}</p>,
)

const SLOTS = {
  newBlock: {
    panelClass: SCROLLING_PANEL,
    render: ({ onFailure }, close) => <NewBlockSheet onFailure={onFailure} onClose={close} />,
  },
  coachInputs: {
    panelClass: SCROLLING_PANEL,
    render: ({ inputs }, close) => <CoachInputsSheet inputs={inputs} onClose={close} />,
  },
  excludedExercises: {
    panelClass: SCROLLING_PANEL,
    render: ({ onFailure }, close) => <Excluded onFailure={onFailure} onClose={close} />,
  },
  exerciseOptions: {
    panelClass: SCROLLING_PANEL,
    render: (props, close) => <ExerciseOptions {...props} onClose={close} />,
  },
  setEditor: {
    render: ({ exercise, storageKey, rowKey, last, suggestion }, close) => (
      <SetEditorSheet
        exercise={exercise}
        storageKey={storageKey}
        rowKey={rowKey}
        last={last}
        suggestion={suggestion}
        onClose={close}
      />
    ),
  },
  brief: { render: ({ day }, close) => <CoachBrief day={day} onClose={close} /> },
  guidance: {
    panelClass: SCROLLING_PANEL,
    render: ({ exercise, onOptions }, close) => (
      <GuidanceSheet exercise={exercise} onOptions={onOptions} onClose={close} />
    ),
  },
  endWorkout: {
    render: ({ onSave, onDiscard }, close) => (
      <EndWorkout
        onResume={close}
        onSave={() => {
          close()
          onSave()
        }}
        onDiscard={() => {
          close()
          onDiscard()
        }}
      />
    ),
  },
  staleWorkout: {
    render: ({ dayTitle, startedAt, onResume, onDiscard }, close) => (
      <StaleWorkout
        dayTitle={dayTitle}
        startedAt={startedAt}
        onResume={() => {
          close()
          onResume()
        }}
        onDiscard={() => {
          close()
          onDiscard()
        }}
      />
    ),
  },
  effort: {
    render: ({ sessionId, summary, onRate }, close) => (
      <EffortPrompt sessionId={sessionId} summary={summary} onRate={onRate} onClose={close} />
    ),
  },
  account: {
    panelClass: SCROLLING_PANEL,
    render: ({ mode, onSignOut, onFailure, onImported }, close) => (
      <AccountData
        mode={mode}
        onSignOut={onSignOut}
        onFailure={onFailure}
        onImported={onImported}
        onClose={close}
      />
    ),
  },
  // The settings sheet scrolls its own body: Help and glossary can be taller than the screen, and
  // the name, email and Preferences must stay reachable.
  settings: {
    panelClass: SCROLLING_PANEL,
    render: (
      { name, email, onPreferences, onPrivacy, onAdmin, onAccount, onExcluded, onSignOut },
      close,
    ) => (
      <SettingsSheet
        name={name}
        email={email}
        version={__APP_VERSION__}
        onPreferences={() => {
          close()
          onPreferences()
        }}
        onPrivacy={() => {
          close()
          onPrivacy()
        }}
        onAdmin={() => {
          close()
          onAdmin()
        }}
        onAccount={(mode) => {
          close()
          onAccount(mode)
        }}
        onExcluded={() => {
          close()
          onExcluded()
        }}
        onSignOut={() => {
          close()
          onSignOut()
        }}
      />
    ),
  },
} satisfies { [K in SheetId]: Slot<K> }

const draw = <K extends SheetId>(id: K, props: SheetProps[K], close: () => void) =>
  (SLOTS[id] as Slot<K>).render(props, close)

/** The content of the open sheet. */
export const renderSheet = (open: OpenSheet, close: () => void) => draw(open.id, open.props, close)

/** The panel classes of the open sheet, if its slot sets any. */
export const panelClassOf = (open: OpenSheet): string | undefined =>
  (SLOTS[open.id] as Slot<SheetId>).panelClass
