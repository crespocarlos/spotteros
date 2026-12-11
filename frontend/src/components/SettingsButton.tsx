import type { JSX } from 'preact'
import * as app from '../i18n/en/app'

interface SettingsButtonProps {
  /** The person's name, or their email while the name is not known. */
  name: string
  onOpen: () => void
}

/** The header avatar: the person's initial in a 44 px circle; it opens the Settings sheet. */
export const SettingsButton = ({ name, onOpen }: SettingsButtonProps): JSX.Element => (
  <button
    type="button"
    aria-label={app.settings}
    onClick={onOpen}
    class="inline-flex min-h-11 min-w-11 items-center justify-center rounded-pill border border-border bg-surface-2 text-sm font-semibold text-text-primary transition-colors duration-(--duration-fast) ease-out hover:bg-border active:bg-border"
  >
    {name.trim().charAt(0).toUpperCase() || '?'}
  </button>
)
