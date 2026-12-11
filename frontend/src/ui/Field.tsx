import type { ComponentChildren, JSX } from 'preact'
import * as session from '../i18n/en/session'

/** What the control must spread so the label, hint and error are wired to it. */
interface ControlProps {
  id: string
  class: string
  'aria-invalid'?: true
  'aria-describedby'?: string
  'aria-required'?: true
}

/** The look of a text input, select or textarea: 16 px text so iOS does not zoom, 44 px tall. */
export const controlClass = (invalid: boolean): string =>
  `min-h-11 w-full rounded-control border bg-surface-2 px-3 py-2 text-input text-text-primary placeholder:text-text-muted outline-none focus:border-accent ${
    invalid ? 'border-danger' : 'border-border'
  }`

interface FieldProps {
  id: string
  label: string
  hint?: string | undefined
  error?: string | undefined
  /** `alert` announces the error when it appears (a refusal after a submit). */
  errorRole?: 'alert'
  required?: boolean
  /** Keep the label for assistive technology only (the placeholder says it for sighted people). */
  hideLabel?: boolean
  /** Renders the control (`<input {...control} />`) with the ids and aria attributes it needs. */
  children: (control: ControlProps) => ComponentChildren
}

/** A labelled form control with an optional hint and error message. */
export const Field = ({
  id,
  label,
  hint,
  error,
  errorRole,
  required,
  hideLabel,
  children,
}: FieldProps): JSX.Element => {
  const hintId = `${id}-hint`
  const errorId = `${id}-error`
  const describedBy = [hint ? hintId : '', error ? errorId : ''].filter(Boolean).join(' ')
  const control: ControlProps = {
    id,
    class: controlClass(!!error),
    ...(error ? { 'aria-invalid': true as const } : {}),
    ...(describedBy ? { 'aria-describedby': describedBy } : {}),
    ...(required ? { 'aria-required': true as const } : {}),
  }
  return (
    <div>
      <label for={id} class={hideLabel ? 'sr-only' : 'block text-sm text-text-secondary'}>
        {label}
        {required && (
          <span class="text-caption font-normal text-text-muted">{` ${session.required}`}</span>
        )}
      </label>
      <div class={hideLabel ? '' : 'mt-label-gap'}>{children(control)}</div>
      {hint && (
        <p id={hintId} class="mt-hint-gap text-caption text-text-muted">
          {hint}
        </p>
      )}
      {error && (
        <p id={errorId} role={errorRole} class="mt-hint-gap text-caption text-danger-soft">
          {error}
        </p>
      )}
    </div>
  )
}
