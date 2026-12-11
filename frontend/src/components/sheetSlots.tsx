// What each sheet id shows. `SLOTS` is total: it must have a slot for every id in `SheetProps`, so
// a new sheet without one does not compile. `SheetHost` draws the slot of whatever is open.
import * as app from '../i18n/en/app'
import type { OpenSheet, SheetId, SheetProps, Slot } from '../sheets'
import type { Exercise } from '../types'
import { lazyComponent } from '../utils/lazyComponent'
import type { AccountDataProps } from './AccountData'
import type { CoachInputsSheetProps, NewBlockSheetProps } from './BlockRequestSheet'
import { CoachBrief } from './CoachBriefSheet'
import type { EffortPromptProps } from './EffortPrompt'
import type { ExerciseOptionsProps } from './ExerciseOptionsSheet'
import { GuidanceLoadError, GuidancePlaceholder } from './GuidanceSheetFallback'
import type { SettingsSheetProps } from './SettingsSheet'
import { EndWorkout, StaleWorkout } from './WorkoutPrompts'

/** About 90 percent of the screen, scrolling inside, still clearing the home indicator. */
const SCROLLING_PANEL = 'sheet-pad max-h-[90dvh] overflow-y-auto px-6 pt-4'

/** The guidance sheet, its text and the video embed are a chunk of their own, loaded on the first "How to". */
const Guidance = lazyComponent<{
  exercise: Exercise
  onOptions?: (() => void) | undefined
  onClose: () => void
}>(() => import('./GuidanceSheet').then((m) => m.GuidanceSheet), GuidancePlaceholder, {
  Error: GuidanceLoadError,
})

/** Settings, Help and the glossary: a chunk of their own, precached (offline-chunks.json) so they open offline. */
const SettingsSheet = lazyComponent<SettingsSheetProps>(
  () => import('./SettingsSheet').then((m) => m.SettingsSheet),
  () => <p class="text-sm text-text-muted">{app.loading}</p>,
)

/** How hard a logged workout felt: shown after a workout ends, so precached too. */
const EffortPrompt = lazyComponent<EffortPromptProps>(
  () => import('./EffortPrompt').then((m) => m.EffortPrompt),
  () => <p class="text-sm text-text-muted">{app.loading}</p>,
)

/** Loads the sheets above that used to be in the entry, so a test that opens one can assert on it at once. */
export const preloadSheets = (): Promise<unknown> =>
  Promise.all([SettingsSheet.preload(), EffortPrompt.preload()])

/** Export, import and delete are used once in a long while: a chunk of their own, loaded when Settings asks for one. */
const Account = lazyComponent<AccountDataProps>(
  () => import('./AccountData').then((m) => m.AccountData),
  () => <p class="text-sm text-text-muted">{app.loading}</p>,
)

/** The numbers of an exercise: steppers are one lazy chunk, loaded when a workout starts (`warmSets`). */
const SetEditor = lazyComponent<SheetProps['setEditor'] & { onClose: () => void }>(
  () => import('./SetEditorSheet').then((m) => m.SetEditorSheet),
  () => <p class="text-sm text-text-muted">{app.loading}</p>,
)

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

/** Asking for a new block and what the coach used: one chunk with its calls, opened from Plan. */
const NewBlock = lazyComponent<NewBlockSheetProps>(
  () => import('./BlockRequestSheet').then((m) => m.NewBlockSheet),
  () => <p class="text-sm text-text-muted">{app.loading}</p>,
)
const CoachInputsBody = lazyComponent<CoachInputsSheetProps>(
  () => import('./BlockRequestSheet').then((m) => m.CoachInputsSheet),
  () => <p class="text-sm text-text-muted">{app.loading}</p>,
)

const SLOTS = {
  newBlock: {
    panelClass: SCROLLING_PANEL,
    render: ({ onFailure }, close) => <NewBlock onFailure={onFailure} onClose={close} />,
  },
  coachInputs: {
    panelClass: SCROLLING_PANEL,
    render: ({ inputs }, close) => <CoachInputsBody inputs={inputs} onClose={close} />,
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
      <SetEditor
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
      <Guidance exercise={exercise} onOptions={onOptions} onClose={close} />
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
      <Account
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
