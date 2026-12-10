import type { ComponentChildren, JSX } from 'preact'

interface CardProps {
  /** The card of the workout in progress: the border turns accent and gets a soft glow (same thickness). */
  active?: boolean
  class?: string
  /** Marks the card a View Transition may name while it runs (utils/motion.ts `withTransition`). */
  transitionName?: string
  children: ComponentChildren
}

export const Card = ({
  active = false,
  class: className,
  transitionName,
  children,
}: CardProps): JSX.Element => (
  <div
    data-transition-name={transitionName}
    class={`relative overflow-hidden rounded-card border bg-surface transition-[border-color,box-shadow] duration-(--duration-base) ease-out ${
      active ? 'border-accent shadow-[0_0_24px_-8px_var(--color-accent)]' : 'border-border'
    } ${className ?? ''}`.trim()}
  >
    {children}
  </div>
)
