import { useCallback, useEffect, useRef, useState } from 'preact/hooks'

const TOAST_MS = 5000
/** An Undo is offered a little longer than a plain message. */
const UNDO_MS = 8000

interface ToastAction {
  label: string
  run: () => void
}

export interface ToastState {
  message: string
  action?: ToastAction
}

export interface ToastApi {
  toast: ToastState | null
  /**
   * Show a message. Without an action it goes away after 5 s; with one (Retry) it stays until the
   * person acts or dismisses it, unless `autoDismiss` is set (an Undo that is offered for a while).
   * A newer message replaces the older. A toast never owns a prompt: nothing happens when it goes away.
   */
  flash: (message: string, action?: ToastAction, autoDismiss?: boolean) => void
  dismiss: () => void
  /** Hover or focus on the toast: the countdown stops while `held`, and starts over when released. */
  hold: (held: boolean) => void
}

export const useToast = (): ToastApi => {
  const [toast, setToast] = useState<ToastState | null>(null)
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  const clearTimer = (): void => {
    if (timerRef.current !== null) clearTimeout(timerRef.current)
    timerRef.current = null
  }

  useEffect(() => clearTimer, [])

  const lastRef = useRef<{ ms: number } | null>(null)

  const flash = useCallback((message: string, action?: ToastAction, autoDismiss = false): void => {
    setToast(action ? { message, action } : { message })
    clearTimer()
    lastRef.current = null
    if (action && !autoDismiss) return
    const ms = action ? UNDO_MS : TOAST_MS
    lastRef.current = { ms }
    timerRef.current = setTimeout(() => {
      timerRef.current = null
      setToast(null)
    }, ms)
  }, [])

  const hold = useCallback((held: boolean): void => {
    const last = lastRef.current
    if (!last) return
    clearTimer()
    if (held) return
    timerRef.current = setTimeout(() => {
      timerRef.current = null
      setToast(null)
    }, last.ms)
  }, [])

  const dismiss = useCallback((): void => {
    clearTimer()
    lastRef.current = null
    setToast(null)
  }, [])

  return { toast, flash, dismiss, hold }
}
