import type { ComponentChildren, JSX } from 'preact'

type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'success'

interface ButtonProps {
  variant?: ButtonVariant
  /** `lg` is the 56 px hero size (Start); `icon` is a 44 px square for an icon-only button. */
  size?: 'md' | 'lg' | 'icon'
  /** Fill the width of the parent. */
  full?: boolean
  /** Busy: disabled, `aria-busy`, with a spinner; the caller still words the label ("Saving…"). */
  loading?: boolean
  disabled?: boolean
  type?: 'button' | 'submit'
  onClick?: (e: MouseEvent) => void
  /** Early signals that a press is coming (used to mount what the button opens, see Collapsible). */
  onPointerDown?: () => void
  onFocus?: () => void
  onMouseEnter?: () => void
  class?: string
  'aria-label'?: string
  'aria-expanded'?: boolean
  'aria-controls'?: string
  children: ComponentChildren
}

const VARIANTS: Record<ButtonVariant, string> = {
  primary: 'bg-accent text-white hover:bg-accent-hover active:bg-accent-pressed',
  success: 'bg-success text-white hover:brightness-110 active:brightness-90',
  secondary: 'border border-border text-text-secondary hover:bg-surface-2 active:bg-surface-2',
  ghost: 'text-text-secondary hover:text-text-primary active:bg-surface-2',
  danger: 'border border-border text-danger-soft hover:bg-surface-2 active:bg-surface-2',
}

const SIZES = {
  md: 'min-h-11 px-4 text-sm',
  lg: 'min-h-14 px-6 text-base',
  icon: 'min-h-11 min-w-11 px-0 text-sm',
}

/** The one button. Every size is at least 44 px tall. */
export const Button = ({
  variant = 'primary',
  size = 'md',
  full = false,
  loading = false,
  disabled = false,
  type = 'button',
  onClick,
  class: className,
  children,
  ...rest
}: ButtonProps): JSX.Element => (
  <button
    type={type}
    disabled={disabled || loading}
    aria-busy={loading ? true : undefined}
    onClick={onClick}
    class={[
      'inline-flex items-center justify-center gap-2 rounded-control font-semibold transition-colors duration-(--duration-fast) ease-out disabled:opacity-50',
      SIZES[size],
      VARIANTS[variant],
      full ? 'w-full' : '',
      className ?? '',
    ]
      .filter(Boolean)
      .join(' ')}
    {...rest}
  >
    {loading && (
      <span
        aria-hidden="true"
        class="h-4 w-4 animate-spin rounded-full border-2 border-current border-t-transparent"
      />
    )}
    {children}
  </button>
)
