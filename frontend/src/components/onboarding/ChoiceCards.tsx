import type { JSX } from 'preact'
import * as session from '../../i18n/en/session'
import { FieldError, invalidProps, leftGroup } from './FieldError'

interface ChoiceCardsProps<T extends string> {
  /** The field key: the group is `field-<id>`. */
  id: string
  label: string
  options: { value: T; label: string; hint: string }[]
  value: T | ''
  error?: string | undefined
  onChange: (value: T) => void
  onBlur: () => void
}

/** A radio group drawn as cards with a plain-language line under each choice. */
export const ChoiceCards = <T extends string>({
  id,
  label,
  options,
  value,
  error,
  onChange,
  onBlur,
}: ChoiceCardsProps<T>): JSX.Element => (
  <div>
    <p id={`legend-${id}`} class="text-sm text-text-secondary">
      {label}
      <span class="text-caption font-normal text-text-muted">{` ${session.required}`}</span>
    </p>
    <div
      {...invalidProps(id, error)}
      tabIndex={-1}
      role="radiogroup"
      aria-labelledby={`legend-${id}`}
      onFocusOut={(e) => leftGroup(e) && onBlur()}
      class="mt-label-gap flex flex-col gap-2 rounded-control outline-none"
    >
      {options.map((option) => (
        <label key={option.value} class="block cursor-pointer">
          <input
            type="radio"
            name={id}
            value={option.value}
            checked={value === option.value}
            onChange={() => onChange(option.value)}
            class="peer sr-only"
          />
          <span class="block min-h-11 rounded-control border border-border px-4 py-3 peer-checked:border-accent peer-checked:bg-accent/10 peer-focus-visible:ring-2 peer-focus-visible:ring-accent-hover">
            <span class="block text-sm font-medium text-text-primary">{option.label}</span>
            <span class="block text-caption text-text-secondary">{option.hint}</span>
          </span>
        </label>
      ))}
    </div>
    <FieldError id={id} message={error} />
  </div>
)
