import type { ComponentChildren, JSX } from 'preact'
import { controlClass } from './Field'
import { Icon } from './Icon'

type SelectProps = Omit<JSX.SelectHTMLAttributes<HTMLSelectElement>, 'class' | 'children'> & {
  /** From `Field`'s control props; without it the select draws the plain control look. */
  class?: string | undefined
  children: ComponentChildren
}

/**
 * A native select with its own chevron: `appearance-none` removes the system arrow, which sits hard
 * against the edge, and the chevron is drawn 12 px from the right edge (`right-3`), centred on the
 * control's own height (not on the label or hint around it). 44 px tall, 16 px text, a visible
 * focus ring. Spread `Field`'s control props on it to get the label, hint and error wiring.
 */
export const Select = ({ class: className, children, ...rest }: SelectProps): JSX.Element => (
  <div class="relative">
    <select
      {...rest}
      class={`${className ?? controlClass(rest['aria-invalid'] === true)} appearance-none pr-10 focus-visible:ring-2 focus-visible:ring-accent-hover`}
    >
      {children}
    </select>
    <span class="pointer-events-none absolute inset-y-0 right-3 flex items-center text-text-muted">
      <Icon name="chevron" size={16} />
    </span>
  </div>
)
