import type { JSX } from 'preact'
import { chevronClass } from './Collapsible'
import { Icon, type IconName } from './Icon'

interface ListRowProps {
  label: string
  icon: IconName
  onClick: () => void
  /** The row opens or closes something below it: it is announced as expandable and its chevron turns. */
  expanded?: boolean
  /** The id of the panel it opens (`aria-controls`). */
  controls?: string
  /** Sign out and the like: the same geometry in the danger colour. */
  danger?: boolean
}

/**
 * One row of a list of actions (Settings): 56 px tall, a leading icon, the label at 16 px on the
 * left and a trailing chevron. Every row of a list uses this, so they all line up.
 */
export const ListRow = ({
  label,
  icon,
  onClick,
  expanded,
  controls,
  danger = false,
}: ListRowProps): JSX.Element => (
  <button
    type="button"
    onClick={onClick}
    aria-expanded={expanded}
    aria-controls={controls}
    class={`flex min-h-14 w-full items-center gap-3 rounded-control border border-border px-4 text-left text-base font-semibold transition-colors duration-(--duration-fast) ease-out focus-visible:ring-2 focus-visible:ring-accent-hover active:bg-surface-2 ${
      danger ? 'text-danger-soft' : 'text-text-primary'
    }`}
  >
    <Icon name={icon} size={20} />
    <span class="flex-1">{label}</span>
    <Icon
      name="chevron"
      size={16}
      class={`text-text-muted ${expanded === undefined ? '-rotate-90' : chevronClass(expanded)}`}
    />
  </button>
)
