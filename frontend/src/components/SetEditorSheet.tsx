import type { JSX } from 'preact'
import * as session from '../i18n/en/session'
import { SHEET_TITLE_ID } from '../sheets'
import type { Exercise, SetRow } from '../types'
import { Button } from '../ui/Button'
import type { LoadSuggestion } from '../utils/progression'
import { SetsPanel } from './SetsPanel'

interface SetEditorSheetProps {
  exercise: Exercise
  storageKey: string
  rowKey: string
  last: readonly SetRow[] | undefined
  suggestion?: LoadSuggestion | undefined
  onClose: () => void
}

/**
 * The sheet the value pill of an exercise opens: large weight and reps steppers (or seconds), the
 * target, last time and Done. It is one lazy chunk (`SetEditorSheet`, with the steppers): the circles
 * and the pill are in the entry chunk, so confirming sets works offline; the numbers need the chunk once.
 */
export const SetEditorSheet = ({
  exercise,
  storageKey,
  rowKey,
  last,
  suggestion,
  onClose,
}: SetEditorSheetProps): JSX.Element => (
  <>
    <h2 id={SHEET_TITLE_ID} class="mb-3 text-center text-base font-semibold text-text-primary">
      {exercise.name}
    </h2>
    <SetsPanel
      storageKey={storageKey}
      rowKey={rowKey}
      exercise={exercise}
      last={last}
      suggestion={suggestion}
    />
    <p class="mt-2 text-caption text-text-muted">{session.unconfirmedOnly}</p>
    <div class="mt-3">
      <Button full onClick={onClose}>
        {session.done}
      </Button>
    </div>
  </>
)
