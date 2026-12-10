import { cleanup, render, screen } from '@testing-library/preact'
import { afterEach, describe, expect, it } from 'vitest'
import { Field } from './Field'
import { FormSection } from './FormSection'

afterEach(cleanup)

describe('FormSection and Field spacing', () => {
  it('puts the field gap between a section title and its fields, with no hand-written margin', () => {
    const { container } = render(
      <FormSection title="Workout style" required>
        <Field id="a" label="A" hint="hint">
          {(c) => <input {...c} />}
        </Field>
        <Field id="b" label="B">
          {(c) => <input {...c} />}
        </Field>
      </FormSection>,
    )
    const section = container.querySelector('section') as HTMLElement
    expect(section.className).toContain('flex-col')
    expect(section.className).toContain('gap-field-gap')
    expect(screen.getByRole('heading', { name: /Workout style/ })).toBeTruthy()
    expect(screen.getByText('(required)')).toBeTruthy()
    expect(container.innerHTML).not.toMatch(/class="[^"]*\b(mt|mb)-\d/)
  })

  it('Field uses the label, hint and error gaps', () => {
    const { container } = render(
      <Field id="a" label="A" hint="hint" error="error">
        {(c) => <input {...c} />}
      </Field>,
    )
    expect(container.querySelector('input')?.parentElement?.className).toContain('mt-label-gap')
    expect(screen.getByText('hint').className).toContain('mt-hint-gap')
    expect(screen.getByText('error').className).toContain('mt-hint-gap')
  })
})
