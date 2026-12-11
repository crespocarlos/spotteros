import type { ComponentChildren, JSX } from 'preact'
import * as session from '../i18n/en/session'

interface FormSectionProps {
  title: string
  /** Shown after the title as "(required)". */
  required?: boolean
  /** Something at the right of the title, such as a "Select all" button. */
  action?: ComponentChildren
  /** Spread on the section (an id and tabindex for focusing it on an error). */
  sectionProps?: JSX.HTMLAttributes<HTMLElement>
  children: ComponentChildren
}

/**
 * A titled block of a form. The gap between the title and the fields, and between the fields, is
 * the one `field-gap` token; the form puts `gap-section-gap` between sections. Nothing in a form
 * writes its own margin.
 */
export const FormSection = ({
  title,
  required,
  action,
  sectionProps,
  children,
}: FormSectionProps): JSX.Element => (
  <section {...sectionProps} class="flex flex-col gap-field-gap outline-none">
    <div class="flex items-center justify-between gap-3">
      <h2 class="font-semibold text-text-primary">
        {title}
        {required && (
          <span class="text-caption font-normal text-text-muted">{` ${session.required}`}</span>
        )}
      </h2>
      {action}
    </div>
    {children}
  </section>
)
