import { cleanup, fireEvent, render, screen } from '@testing-library/preact'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { data } from '../data'
import { resetEntries } from '../nav'
import { installFakeHistory, settle } from '../testing/fakeHistory'
import type { Profile } from '../types'
import { OnboardingForm } from './OnboardingForm'

vi.mock('../data', () => ({ data: { saveProfile: vi.fn() } }))

beforeEach(() => {
  installFakeHistory()
})
afterEach(() => {
  cleanup()
  resetEntries()
  vi.unstubAllGlobals()
})

const form = (props: Partial<Parameters<typeof OnboardingForm>[0]> = {}) =>
  render(<OnboardingForm onFailure={() => false} onComplete={() => {}} {...props} />)

describe('the preferences form', () => {
  it('draws every select through ui/Select, with its chevron and a 44 px, 16 px control', () => {
    const { container } = form({ updateOnly: true })
    const selects = [...container.querySelectorAll('select')]
    // The workout length is the only select left: days are one segmented control.
    expect(selects).toHaveLength(1)
    for (const select of selects) {
      expect(select.className).toContain('appearance-none')
      expect(select.className).toContain('min-h-11')
      expect(select.className).toContain('text-input')
      const wrapper = select.parentElement as HTMLElement
      expect(wrapper.className).toContain('relative')
      expect(wrapper.querySelector('svg')?.parentElement?.className).toContain('right-3')
    }
  })

  it('puts its fields in FormSections with the shared spacing and writes no margins of its own', () => {
    const { container } = form({ updateOnly: true })
    const sections = [...container.querySelectorAll('section')]
    expect(sections.length).toBeGreaterThanOrEqual(4)
    for (const s of sections) expect(s.className).toContain('gap-field-gap')
    expect(container.querySelector('form')?.className).toContain('gap-section-gap')
    expect(container.innerHTML).not.toMatch(/class="[^"]*\b(mt|mb)-[0-9]/)
  })

  it('the Back button is a PageHeader button and the system Back does the same', async () => {
    const onCancel = vi.fn()
    const fake = installFakeHistory()
    form({ onCancel, updateOnly: true })
    await settle()
    expect(fake.index).toBe(1)
    fireEvent.click(screen.getByRole('button', { name: 'Back to workouts' }))
    expect(onCancel).toHaveBeenCalledTimes(1)
    cleanup()
    await settle()
    expect(fake.index).toBe(0)
  })

  it('system Back closes the page', async () => {
    const onCancel = vi.fn()
    const fake = installFakeHistory()
    form({ onCancel, updateOnly: true })
    await settle()
    fake.back()
    await settle()
    expect(onCancel).toHaveBeenCalledTimes(1)
  })

  const saved: Profile = {
    experience: 'intermediate',
    goal: 'strength',
    days_min: 3,
    days_max: 4,
    session_minutes: 60,
    equipment: ['dumbbells', 'barbell'],
    avoid_equipment: [],
    injuries: [],
    injury_note: '',
    avoid_note: '',
    favourites_note: '',
    remarks: '',
  }
  const bar = (container: Element): HTMLElement =>
    container.querySelector('[data-sticky-actions]') as HTMLElement

  it('keeps the action bar sticky inside the page, not fixed, with room under the last field', () => {
    const { container } = form({ updateOnly: true, initialProfile: saved, onCancel: () => {} })
    expect(bar(container).className).toContain('sticky')
    expect(bar(container).className).not.toContain('fixed')
    expect(bar(container).className).toContain('sticky-actions')
    // The form ends with bottom padding, so the last field is never under the bar.
    expect(container.querySelector('form')?.className).toContain('pb-6')
    // It is the last thing in the form, after every field.
    expect(container.querySelector('form')?.lastElementChild).toBe(bar(container))
  })

  it('says "No changes" and is disabled until a field differs from the saved profile', () => {
    const { container } = form({ updateOnly: true, initialProfile: saved, onCancel: () => {} })
    const button = bar(container).querySelector('button') as HTMLButtonElement
    expect(button.textContent).toBe('No changes')
    expect(button.disabled).toBe(true)
    fireEvent.input(screen.getByLabelText('Other remarks'), { target: { value: 'sore knee' } })
    expect(button.textContent).toBe('Update preferences')
    expect(button.disabled).toBe(false)
    // Putting it back is no change again.
    fireEvent.input(screen.getByLabelText('Other remarks'), { target: { value: '' } })
    expect(button.disabled).toBe(true)
  })

  it('shows a saving state while the profile is being saved', async () => {
    let finish: (v: { ok: true; data: null }) => void = () => {}
    vi.mocked(data.saveProfile).mockReturnValue(
      new Promise((resolve) => {
        finish = resolve
      }) as ReturnType<typeof data.saveProfile>,
    )
    const { container } = form({ updateOnly: true, initialProfile: saved, onCancel: () => {} })
    fireEvent.input(screen.getByLabelText('Other remarks'), { target: { value: 'x' } })
    fireEvent.submit(container.querySelector('form') as HTMLFormElement)
    await settle()
    const button = bar(container).querySelector('button') as HTMLButtonElement
    expect(button.textContent).toContain('Saving')
    expect(button.disabled).toBe(true)
    finish({ ok: true, data: null })
    await settle()
  })

  it('names the field to fix in the bar and scrolls to the first invalid field', () => {
    const scroll = vi.fn()
    Element.prototype.scrollIntoView = scroll
    const { container } = form({ updateOnly: true })
    fireEvent.submit(container.querySelector('form') as HTMLFormElement)
    expect(bar(container).textContent).toContain('Please fix: experience, goal')
    expect(scroll).toHaveBeenCalledTimes(1)
  })

  it('lifts the bar by the part of the layout viewport the keyboard hides', async () => {
    const listeners: Record<string, () => void> = {}
    vi.stubGlobal('visualViewport', {
      height: 400,
      offsetTop: 0,
      addEventListener: (type: string, cb: () => void) => {
        listeners[type] = cb
      },
      removeEventListener: () => {},
    })
    vi.stubGlobal('innerHeight', 700)
    const { container } = form({ updateOnly: true, initialProfile: saved, onCancel: () => {} })
    await settle()
    expect(bar(container).style.bottom).toBe('300px')
  })

  it('says, before the first block, which language the program will be written in', () => {
    form()
    expect(screen.getByText(/Your program will be written in English\./)).toBeTruthy()
    cleanup()
    form({ updateOnly: true, onCancel: () => {} })
    expect(screen.queryByText(/Your program will be written in/)).toBeNull()
  })
})
