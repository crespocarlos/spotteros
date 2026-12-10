import { cleanup, render, screen } from '@testing-library/preact'
import { afterEach, describe, expect, it } from 'vitest'
import { Field } from './Field'

afterEach(cleanup)

describe('Field', () => {
  it('labels the control and uses 16 px text and a 44 px height', () => {
    render(
      <Field id="email" label="Email">
        {(control) => <input {...control} />}
      </Field>,
    )
    const input = screen.getByLabelText('Email')
    expect(input.className).toContain('text-input')
    expect(input.className).toContain('min-h-11')
    expect(input.hasAttribute('aria-invalid')).toBe(false)
    expect(input.hasAttribute('aria-describedby')).toBe(false)
  })

  it('marks the control invalid and points it at the error message', () => {
    render(
      <Field id="code" label="Code" error="Enter the code.">
        {(control) => <input {...control} />}
      </Field>,
    )
    const input = screen.getByLabelText('Code')
    expect(input.getAttribute('aria-invalid')).toBe('true')
    const error = screen.getByText('Enter the code.')
    expect(input.getAttribute('aria-describedby')).toBe(error.id)
    expect(input.className).toContain('border-danger')
  })

  it('describes the control by the hint and the error together', () => {
    render(
      <Field id="n" label="Name" hint="As on your card" error="Required">
        {(control) => <input {...control} />}
      </Field>,
    )
    const ids = (screen.getByLabelText('Name').getAttribute('aria-describedby') ?? '').split(' ')
    expect(ids).toEqual([screen.getByText('As on your card').id, screen.getByText('Required').id])
  })

  it('shows a required marker and marks the control required', () => {
    render(
      <Field id="goal" label="Goal" required>
        {(control) => <select {...control} />}
      </Field>,
    )
    expect(screen.getByText('(required)')).toBeTruthy()
    expect(screen.getByLabelText(/Goal/).getAttribute('aria-required')).toBe('true')
  })

  it('can keep the label for screen readers only', () => {
    render(
      <Field id="e" label="Email" hideLabel>
        {(control) => <input {...control} />}
      </Field>,
    )
    expect(screen.getByText('Email').className).toContain('sr-only')
    expect(screen.getByLabelText('Email')).toBeTruthy()
  })
})
