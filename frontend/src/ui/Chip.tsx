import type { ComponentChildren, JSX } from 'preact'

type ChipTone = 'accent' | 'warning' | 'danger'

interface ChipProps {
  selected: boolean
  onClick: () => void
  /** The colour of the selected state: accent for choices, warning for injuries, danger for avoids. */
  tone?: ChipTone
  children: ComponentChildren
}

const SELECTED: Record<ChipTone, string> = {
  accent: 'border-accent bg-accent/20 text-accent-hover',
  warning: 'border-warning bg-warning/20 text-warning-soft',
  danger: 'border-danger bg-danger/20 text-danger-soft',
}

/** A toggle chip (a pressed button), 44 px tall. */
export const Chip = ({ selected, onClick, tone = 'accent', children }: ChipProps): JSX.Element => (
  <button
    type="button"
    aria-pressed={selected}
    onClick={onClick}
    class={`inline-flex min-h-11 items-center rounded-pill border px-4 text-sm transition-colors duration-(--duration-fast) ease-out ${
      selected ? SELECTED[tone] : 'border-border bg-transparent text-text-secondary'
    }`}
  >
    {children}
  </button>
)
