import type { JSX } from 'preact'
import { useRef } from 'preact/hooks'

interface SegmentedProps {
  /** Names the group for assistive technology. */
  label: string
  options: readonly number[]
  /** The selected option, or null when none is. */
  value: number | null
  onChange: (value: number) => void
}

/**
 * A row of seven equal cells that are a radio group: one cell is selected, arrow keys move and
 * select, Home and End jump. It never wraps: at 320 px each cell is about 38 px wide and 44 px high
 * (the one control allowed to be narrower than 44 px, see e2e/support/layout.ts). The selected cell
 * is also bold with a thicker border, so colour is not the only signal.
 */
export const Segmented = ({ label, options, value, onChange }: SegmentedProps): JSX.Element => {
  const group = useRef<HTMLDivElement>(null)
  // One cell is in the tab order: the selected one, else the first.
  const tabbable = value !== null && options.includes(value) ? value : options[0]

  const move = (e: KeyboardEvent, index: number): void => {
    const last = options.length - 1
    const target =
      e.key === 'ArrowRight' || e.key === 'ArrowDown'
        ? (index + 1) % options.length
        : e.key === 'ArrowLeft' || e.key === 'ArrowUp'
          ? (index + last) % options.length
          : e.key === 'Home'
            ? 0
            : e.key === 'End'
              ? last
              : -1
    if (target < 0) return
    e.preventDefault()
    const next = options[target]
    if (next === undefined) return
    onChange(next)
    group.current?.querySelectorAll<HTMLElement>('[role="radio"]')[target]?.focus()
  }

  return (
    <div ref={group} role="radiogroup" aria-label={label} class="grid grid-cols-7 gap-1">
      {options.map((n, i) => {
        const selected = n === value
        return (
          // biome-ignore lint/a11y/useSemanticElements: a radio drawn as a button cell, with the roving tabindex and arrow keys of the radio pattern (a native input would need a hidden input and a label per cell)
          <button
            key={n}
            type="button"
            role="radio"
            aria-checked={selected}
            tabIndex={n === tabbable ? 0 : -1}
            onClick={() => onChange(n)}
            onKeyDown={(e) => move(e, i)}
            class={`flex min-h-11 items-center justify-center rounded-control border px-0 text-sm transition-colors duration-(--duration-fast) ease-out ${
              selected
                ? 'border-2 border-accent bg-accent/20 font-bold text-accent-hover'
                : 'border-border bg-transparent text-text-secondary'
            }`}
          >
            {n}
          </button>
        )
      })}
    </div>
  )
}
