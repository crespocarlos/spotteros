import type { JSX } from 'preact'
import type { ToastState } from '../hooks/useToast'
import * as workout from '../i18n/en/workout'
import { Button } from '../ui/Button'
import { Icon } from '../ui/Icon'

interface ToastProps {
  toast: ToastState
  onDismiss: () => void
  /** Hover or focus is on the toast (true) or left it (false): pauses the auto-dismiss. */
  onHold?: ((held: boolean) => void) | undefined
  /** Which bars are pinned under it: the toast stacks above them (see "Bottom stack" in index.css). */
  stack?: { timer: boolean; rest: boolean }
}

/** The bottom offset of the toast: above every bar that is showing, never over one. */
export const toastBottom = (stack: { timer: boolean; rest: boolean }): string => {
  const parts = ['var(--bar-bottom)']
  if (stack.timer) parts.push('var(--timer-bar-h)', 'var(--bar-gap)')
  if (stack.rest) parts.push('var(--rest-bar-h)', 'var(--bar-gap)')
  return `calc(${parts.join(' + ')})`
}

/**
 * A card inside the app column (the column of the tab bar and the page, `max-w-lg`, centred), above
 * the bars that are showing. The message wraps on the left; Undo (or Retry) and Dismiss are 44 px
 * buttons grouped on the right. While the pointer is over it or the focus is inside, its countdown stops.
 */
export const Toast = ({ toast, onDismiss, onHold, stack }: ToastProps): JSX.Element => {
  return (
    <div
      role="status"
      class="toast fixed z-50 mx-auto max-w-lg animate-slide-up"
      style={{ bottom: toastBottom(stack ?? { timer: false, rest: false }) }}
      onPointerEnter={() => onHold?.(true)}
      onPointerLeave={() => onHold?.(false)}
      onFocusIn={() => onHold?.(true)}
      onFocusOut={() => onHold?.(false)}
    >
      <div class="flex items-center gap-2 rounded-control border-[1.5px] border-time/60 bg-surface-float p-3 shadow-floating">
        <p class="min-w-0 flex-1 break-words text-sm text-text-primary">{toast.message}</p>
        <div class="flex shrink-0 items-center gap-2">
          {toast.action && (
            <Button
              onClick={() => {
                onDismiss()
                toast.action?.run()
              }}
              class="shrink-0"
            >
              {toast.action.label}
            </Button>
          )}
          <Button
            variant="ghost"
            size="icon"
            onClick={onDismiss}
            class="shrink-0"
            aria-label={workout.toastDismiss}
          >
            <Icon name="close" size={16} />
          </Button>
        </div>
      </div>
    </div>
  )
}
