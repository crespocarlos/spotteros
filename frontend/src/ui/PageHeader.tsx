import type { ComponentChildren, JSX } from 'preact'
import * as app from '../i18n/en/app'
import { Icon } from './Icon'

interface PageHeaderProps {
  title: string
  description?: ComponentChildren
  /** Where Back goes, in words ("workouts"): the button's accessible name is "Back to <backTo>". */
  backTo?: string
  onBack: () => void
}

/**
 * The top of a full page (Preferences, Privacy): a Back button, the title and an optional
 * description, all on one left edge. The button is a 44 px target whose extra hit area reaches
 * outward with a negative margin (`-ml-3` against `pl-3`), so its icon lines up with the title and
 * the text below, and it has a pressed and a focus state. The header keeps itself below the notch
 * (`.page-header`).
 */
export const PageHeader = ({
  title,
  description,
  backTo = app.placeWorkouts,
  onBack,
}: PageHeaderProps): JSX.Element => (
  <header class="page-header pb-4">
    <button
      type="button"
      onClick={onBack}
      aria-label={app.backTo(backTo)}
      class="-ml-3 inline-flex min-h-11 min-w-11 items-center gap-1 rounded-control pr-4 pl-3 text-sm font-semibold text-text-secondary transition-colors duration-(--duration-fast) ease-out hover:text-text-primary active:bg-surface-2 focus-visible:ring-2 focus-visible:ring-accent-hover"
    >
      <Icon name="back" size={18} />
      {app.back}
    </button>
    <h1 class="mt-hint-gap text-xl font-bold text-text-primary">{title}</h1>
    {description && <p class="mt-hint-gap text-sm text-text-secondary">{description}</p>}
  </header>
)
