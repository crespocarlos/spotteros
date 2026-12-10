import type { JSX } from 'preact'

export const FieldError = ({
  id,
  message,
}: {
  id: string
  message?: string | undefined
}): JSX.Element | null =>
  message ? (
    <p id={`error-${id}`} class="mt-hint-gap text-caption text-danger-soft">
      {message}
    </p>
  ) : null

/** aria attributes shared by every field that can show an error (the id is what `focusField` finds). */
export const invalidProps = (
  id: string,
  error: string | undefined,
): { id: string; 'aria-invalid'?: true; 'aria-describedby'?: string } =>
  error
    ? { id: `field-${id}`, 'aria-invalid': true, 'aria-describedby': `error-${id}` }
    : { id: `field-${id}` }

/** True when focus moved out of `group` altogether (not between two of its own controls). */
export const leftGroup = (e: FocusEvent): boolean =>
  !(e.currentTarget as HTMLElement).contains(e.relatedTarget as Node | null)
