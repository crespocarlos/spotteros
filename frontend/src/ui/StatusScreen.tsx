import type { ComponentChildren, JSX } from 'preact'
import { useEffect, useRef } from 'preact/hooks'
import * as app from '../i18n/en/app'
import { supportHref } from '../utils/support'
import { Button } from './Button'

interface Action {
  label: string
  onClick: () => void
  /** Busy: the button is disabled and shows a spinner (the label still says what is happening). */
  loading?: boolean
}

interface StatusScreenProps {
  /** The first line: the page's one `h1`, which takes the focus when the screen appears. */
  title: string
  /** The explanation; pass extra lines (the signed-in address, the next step) as more children. */
  children: ComponentChildren
  /** The main way out: Retry, Check again, Use a different account. */
  action?: Action
  /** A second way out, drawn quieter: Edit my answers, Sign out. */
  secondary?: Action[]
  /** The subject of the "Email support" link; the link is left out when no support address is set. */
  support?: string
}

/** A full-screen message: logo, the body and the way out. */
export const StatusScreen = ({
  title,
  children,
  action,
  secondary = [],
  support,
}: StatusScreenProps): JSX.Element => {
  const href = support ? supportHref(support) : null
  const heading = useRef<HTMLHeadingElement>(null)
  // A screen reader starts at the title of a screen that replaces another one.
  useEffect(() => heading.current?.focus(), [])
  return (
    // The side padding is on the inner box: `.app-shell` sets its own padding (the safe-area insets), and a padding
    // class on the same element would lose to it, leaving the text against the screen edge.
    <div class="app-shell flex min-h-screen items-center justify-center bg-app-bg">
      <div class="flex w-full max-w-sm flex-col items-center gap-4 px-6 text-center">
        <img src="/icon-192x192.png" alt="" class="h-16 w-16 rounded-card" />
        <div class="flex flex-col gap-2 text-text-secondary">
          <h1 ref={heading} tabIndex={-1} class="text-base font-normal outline-none">
            {title}
          </h1>
          {children}
        </div>
        {(action || secondary.length > 0 || href) && (
          <div class="mt-2 flex w-full flex-col gap-2">
            {action && (
              <Button full loading={action.loading ?? false} onClick={action.onClick}>
                {action.label}
              </Button>
            )}
            {secondary.map((a) => (
              <Button key={a.label} full variant="secondary" onClick={a.onClick}>
                {a.label}
              </Button>
            ))}
            {href && (
              <a
                href={href}
                class="inline-flex min-h-11 items-center justify-center rounded-control text-sm font-semibold text-accent-hover underline active:bg-surface-2 focus-visible:ring-2 focus-visible:ring-accent-hover"
              >
                {app.emailSupport}
              </a>
            )}
          </div>
        )}
      </div>
    </div>
  )
}
