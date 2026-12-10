import { act, cleanup, fireEvent, render, screen } from '@testing-library/preact'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { data } from '../../data'
import { draftKey } from '../../hooks/useDraft'
import { resetEntries } from '../../nav'
import { installFakeHistory, settle } from '../../testing/fakeHistory'
import { OnboardingForm } from '../OnboardingForm'
import type { FormState } from '../profileForm.ts'
import { EMPTY, isFlexible, pickDays, toggleFlexible } from './model'

vi.mock('../../data', () => ({ data: { saveProfile: vi.fn() } }))

beforeEach(() => {
  installFakeHistory()
  localStorage.clear()
  Element.prototype.scrollIntoView = vi.fn()
})
afterEach(() => {
  cleanup()
  resetEntries()
  vi.clearAllMocks()
})

const form = (props: Partial<Parameters<typeof OnboardingForm>[0]> = {}) =>
  render(<OnboardingForm onFailure={() => false} onComplete={() => {}} userId="u1" {...props} />)

const next = () => fireEvent.click(screen.getByRole('button', { name: 'Next' }))
const pick = (name: RegExp) => fireEvent.click(screen.getByRole('radio', { name }))

const fillAbout = () => {
  pick(/Intermediate/)
  pick(/Get stronger/)
}
const fillSchedule = () => {
  fireEvent.click(screen.getByRole('radio', { name: '3' }))
  fireEvent.change(screen.getByLabelText(/Workout length/), { target: { value: '60' } })
}
const totals = () => document.querySelector('[data-equipment-total]')?.textContent ?? ''
const fillEquipment = () => fireEvent.click(screen.getByRole('button', { name: 'Commercial gym' }))

describe('the stepper', () => {
  it('starts at step 1 of 4 with a progress bar and no Back', () => {
    form()
    expect(screen.getByText(/Step 1 of 4/)).toBeTruthy()
    const bar = screen.getByRole('progressbar')
    expect(bar.getAttribute('aria-valuenow')).toBe('1')
    expect(bar.querySelectorAll('[data-filled="true"]')).toHaveLength(1)
    expect(screen.queryByRole('button', { name: 'Back' })).toBeNull()
  })

  it('walks the four steps forward and back, with Back and Next in the sticky bar', () => {
    const { container } = form()
    fillAbout()
    next()
    expect(screen.getByText(/Step 2 of 4/)).toBeTruthy()
    expect(container.querySelector('[data-sticky-actions]')?.textContent).toContain('Next')
    fillSchedule()
    next()
    expect(screen.getByText(/Step 3 of 4/)).toBeTruthy()
    fillEquipment()
    next()
    expect(screen.getByText(/Step 4 of 4/)).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Save and continue' })).toBeTruthy()
    expect(screen.getByText(/not medical advice/)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Back' }))
    expect(screen.getByText(/Step 3 of 4/)).toBeTruthy()
  })

  it('Back on step 1 cancels when onCancel exists', async () => {
    const onCancel = vi.fn()
    form({ onCancel, resubmit: true })
    await settle()
    fireEvent.click(screen.getAllByRole('button', { name: /^Back/ }).pop() as HTMLElement)
    expect(onCancel).toHaveBeenCalledTimes(1)
  })

  it('Next on an invalid step stays, names the field in the bar and focuses the first one', () => {
    const { container } = form()
    next()
    expect(screen.getByText(/Step 1 of 4/)).toBeTruthy()
    expect(container.querySelector('[data-sticky-actions]')?.textContent).toContain(
      'Please fix: experience, goal',
    )
    expect(document.activeElement?.id).toBe('field-experience')
    expect(Element.prototype.scrollIntoView).toHaveBeenCalled()
    expect(screen.getByText('Pick your experience level.')).toBeTruthy()
  })

  it('validates a field when it loses focus', () => {
    form()
    const group = screen.getByRole('radiogroup', { name: /Experience level/ })
    fireEvent.focusOut(group)
    expect(screen.getByText('Pick your experience level.')).toBeTruthy()
    pick(/Beginner/)
    expect(screen.queryByText('Pick your experience level.')).toBeNull()
  })

  it('describes goals and experience in plain language', () => {
    form()
    expect(screen.getByText('Heavier weights and fewer reps on the big lifts')).toBeTruthy()
    expect(screen.getByText('New to lifting, or back after a long break')).toBeTruthy()
  })

  it('validates the workout length on blur', () => {
    form()
    fillAbout()
    next()
    fireEvent.blur(screen.getByLabelText(/Workout length/))
    expect(screen.getByText('Choose a workout length.')).toBeTruthy()
  })

  it('uses 44 px chips and 16 px inputs', () => {
    form()
    fillAbout()
    next()
    expect(screen.getByRole('radio', { name: '3' }).className).toContain('min-h-11')
    expect(screen.getByLabelText(/Workout length/).className).toContain('text-input')
  })
})

describe('Back through the steps', () => {
  const toStep = (n: number) => {
    // Steps 1 to 3 need valid answers; the equipment one is filled by the preset.
    if (n >= 1) {
      fillAbout()
      next()
    }
    if (n >= 2) {
      fillSchedule()
      next()
    }
    if (n >= 3) {
      fillEquipment()
      next()
    }
  }

  it('gives each step after the first one history entry and none on the first', async () => {
    const fake = installFakeHistory()
    form()
    await settle()
    expect(fake.index).toBe(0)
    toStep(3)
    await settle()
    expect(fake.index).toBe(3)
  })

  it('the Next of the last-but-one step and the Save of the last are two buttons, so the tap cannot submit', async () => {
    // One reused element would turn into the submit button before the click's default action: the form would be
    // sent from the Equipment step and the Health step never shown (found by the browser tests, e2e/onboarding).
    form()
    toStep(2)
    await settle()
    fillEquipment()
    const nextButton = screen.getByRole('button', { name: 'Next' })
    expect(nextButton.getAttribute('type')).toBe('button')
    next()
    await settle()
    const saveButton = screen.getByRole('button', { name: 'Save and continue' })
    expect(saveButton).not.toBe(nextButton)
    expect(nextButton.isConnected).toBe(false)
    expect(data.saveProfile).not.toHaveBeenCalled()
  })

  it('system Back goes from step n to n - 1 and keeps the answers', async () => {
    const fake = installFakeHistory()
    form()
    toStep(2)
    await settle()
    expect(screen.getByText(/Step 3 of 4/)).toBeTruthy()
    fake.back()
    await settle()
    expect(screen.getByText(/Step 2 of 4/)).toBeTruthy()
    expect((screen.getByLabelText(/Workout length/) as HTMLSelectElement).value).toBe('60')
    expect(fake.index).toBe(1)
    fake.back()
    await settle()
    expect(screen.getByText(/Step 1 of 4/)).toBeTruthy()
    expect((screen.getByRole('radio', { name: /Intermediate/ }) as HTMLInputElement).checked).toBe(
      true,
    )
    expect(fake.index).toBe(0)
  })

  it('the Back button takes the same path and pops the entry', async () => {
    const fake = installFakeHistory()
    form()
    toStep(2)
    await settle()
    fireEvent.click(screen.getByRole('button', { name: 'Back' }))
    await settle()
    expect(screen.getByText(/Step 2 of 4/)).toBeTruthy()
    expect(fake.index).toBe(1)
    // Going forward again pushes a fresh entry.
    next()
    await settle()
    expect(fake.index).toBe(2)
  })

  it('on step 1 with a way out, system Back follows onCancel; without one nothing is trapped', async () => {
    const fake = installFakeHistory()
    const onCancel = vi.fn()
    form({ onCancel, resubmit: true })
    await settle()
    expect(fake.index).toBe(1)
    toStep(1)
    await settle()
    expect(fake.index).toBe(2)
    fake.back()
    await settle()
    expect(screen.getByText(/Step 1 of 4/)).toBeTruthy()
    expect(onCancel).not.toHaveBeenCalled()
    fake.back()
    await settle()
    expect(onCancel).toHaveBeenCalledTimes(1)
  })

  it('leaves no entry behind after cancelling or finishing', async () => {
    const fake = installFakeHistory()
    const first = form()
    toStep(3)
    await settle()
    expect(fake.index).toBe(3)
    first.unmount()
    await settle()
    expect(fake.index).toBe(0)

    localStorage.clear()
    const second = installFakeHistory()
    vi.mocked(data.saveProfile).mockResolvedValue({ ok: true, data: null })
    let done = false
    form({
      onComplete: () => {
        done = true
      },
    })
    toStep(3)
    await settle()
    fireEvent.click(screen.getByRole('button', { name: 'Save and continue' }))
    await settle()
    expect(done).toBe(true)
    cleanup()
    await settle()
    expect(second.index).toBe(0)
  })

  it('a server error that sends the person to an earlier step releases the entries above', async () => {
    const fake = installFakeHistory()
    vi.mocked(data.saveProfile).mockResolvedValue({
      ok: false,
      error: { kind: 'invalid_profile', fields: { goal: 'Pick a goal.' } },
    } as never)
    form()
    toStep(3)
    await settle()
    fireEvent.click(screen.getByRole('button', { name: 'Save and continue' }))
    await settle()
    expect(screen.getByText(/Step 1 of 4/)).toBeTruthy()
    expect(fake.index).toBe(0)
  })
})

describe('days per week', () => {
  const v = (min: string, max: string): FormState => ({ ...EMPTY, daysMin: min, daysMax: max })

  it('is one segmented control; a fixed number maps to days_min = days_max', () => {
    expect(pickDays(v('', ''), 4)).toEqual({ daysMin: '4', daysMax: '4' })
  })

  it('the flexible toggle adds one day and never goes past 7', () => {
    expect(toggleFlexible(v('3', '3'))).toEqual({ daysMin: '3', daysMax: '4' })
    expect(toggleFlexible(v('3', '4'))).toEqual({ daysMin: '3', daysMax: '3' })
    expect(toggleFlexible(v('7', '7'))).toEqual({ daysMin: '7', daysMax: '7' })
    expect(isFlexible(v('3', '4'))).toBe(true)
    expect(pickDays(v('3', '4'), 5)).toEqual({ daysMin: '5', daysMax: '6' })
    expect(pickDays(v('3', '4'), 7)).toEqual({ daysMin: '7', daysMax: '7' })
    expect(pickDays(v('2', '5'), 3)).toEqual({ daysMin: '3', daysMax: '5' })
  })

  it('words the flexible summary from the stored range, and says why 7 days cannot be flexible', () => {
    const { rerender } = form({
      initialProfile: {
        experience: 'beginner',
        goal: 'strength',
        days_min: 3,
        days_max: 5,
        session_minutes: 60,
        equipment: ['barbell'],
        avoid_equipment: [],
        injuries: [],
        injury_note: '',
        avoid_note: '',
        favourites_note: '',
        remarks: '',
      },
    })
    next()
    expect(screen.getByText('3 days a week, up to 5 when it suits you.')).toBeTruthy()
    expect(screen.queryByText('Already every day')).toBeNull()
    fireEvent.click(screen.getByRole('radio', { name: '7' }))
    const box = screen.getByRole('checkbox', { name: /flexible/ }) as HTMLInputElement
    expect(box.disabled).toBe(true)
    expect(screen.getByText('Already every day')).toBeTruthy()
    expect(box.getAttribute('aria-describedby')).toBe('days-flexible-hint')
    expect(screen.getByText('Exactly 7 days a week.')).toBeTruthy()
    void rerender
  })

  it('saves the flexible choice as days_min and days_max', async () => {
    vi.mocked(data.saveProfile).mockResolvedValue({ ok: true, data: null })
    const onComplete = vi.fn()
    form({ onComplete })
    fillAbout()
    next()
    fireEvent.click(screen.getByRole('radio', { name: '3' }))
    expect(screen.getByText('Exactly 3 days a week.')).toBeTruthy()
    fireEvent.click(screen.getByRole('checkbox', { name: /flexible/ }))
    expect(screen.getByText('3 days a week, up to 4 when it suits you.')).toBeTruthy()
    fireEvent.change(screen.getByLabelText(/Workout length/), { target: { value: '60' } })
    next()
    fillEquipment()
    next()
    fireEvent.click(screen.getByRole('button', { name: 'Save and continue' }))
    await settle()
    const payload = vi.mocked(data.saveProfile).mock.calls[0]
    expect(payload?.[0]).toBe('submit')
    expect(payload?.[1]).toMatchObject({ days_min: 3, days_max: 4, session_minutes: 60 })
    expect(onComplete).toHaveBeenCalled()
  })
})

describe('equipment', () => {
  it('shows a total and a count per category, and presets fill the selection', () => {
    form()
    fillAbout()
    next()
    fillSchedule()
    next()
    expect(totals()).toMatch(/^0 have of \d+/)
    fillEquipment()
    expect(totals()).not.toMatch(/^0 have of/)
    const trigger = screen.getByRole('button', { name: /Free Weights & Bars \d+ have/ })
    expect(trigger.getAttribute('aria-expanded')).toBe('false')
    fireEvent.click(trigger)
    expect(trigger.getAttribute('aria-expanded')).toBe('true')
  })

  it('needs at least one item to continue', () => {
    form()
    fillAbout()
    next()
    fillSchedule()
    next()
    next()
    expect(screen.getByText('Pick at least one piece of equipment.')).toBeTruthy()
    expect(document.activeElement).toBe(
      document.querySelector('#field-equipment button[aria-pressed]'),
    )
    expect(document.activeElement?.getAttribute('aria-pressed')).not.toBeNull()
  })

  it('refuses a list where every owned item is marked never use', () => {
    form()
    fillAbout()
    next()
    fillSchedule()
    next()
    fireEvent.click(screen.getByRole('button', { name: /Free Weights & Bars/ }))
    const chip = (label: string) => screen.getByRole('button', { name: new RegExp(`^${label},`) })
    fireEvent.click(chip('Barbell'))
    fireEvent.click(chip('Barbell'))
    next()
    expect(screen.getByText(/Step 3 of 4/)).toBeTruthy()
    expect(
      screen.getByText('Keep at least one piece of equipment you are happy to use.'),
    ).toBeTruthy()
    expect(document.activeElement).toBe(
      document.querySelector('#field-equipment button[aria-pressed]'),
    )
    // One item that is not avoided is enough.
    fireEvent.click(chip('Dumbbells'))
    expect(screen.queryByText(/happy to use/)).toBeNull()
    next()
    expect(screen.getByText(/Step 4 of 4/)).toBeTruthy()
  })

  it('refuses it on the Preferences page too, and sends nothing', async () => {
    vi.mocked(data.saveProfile).mockResolvedValue({ ok: true, data: null })
    form({
      updateOnly: true,
      initialProfile: {
        experience: 'intermediate',
        goal: 'strength',
        days_min: 3,
        days_max: 3,
        session_minutes: 60,
        equipment: ['barbell'],
        avoid_equipment: ['barbell'],
        injuries: [],
        injury_note: '',
        avoid_note: '',
        favourites_note: '',
        remarks: '',
      },
    })
    fireEvent.input(screen.getByLabelText('Other remarks'), { target: { value: 'x' } })
    fireEvent.click(screen.getByRole('button', { name: 'Update preferences' }))
    await settle()
    expect(screen.getAllByText(/happy to use/).length).toBeGreaterThan(0)
    expect(data.saveProfile).not.toHaveBeenCalled()
    expect(document.activeElement?.getAttribute('aria-pressed')).not.toBeNull()
  })
})

describe('the equipment list with three states', () => {
  const toEquipment = () => {
    form()
    fillAbout()
    next()
    fillSchedule()
    next()
  }
  const open = (name: RegExp) => fireEvent.click(screen.getByRole('button', { name }))
  const chip = (label: string) =>
    screen.getByRole('button', { name: new RegExp(`^${label},`) }) as HTMLButtonElement

  it('has one section, a legend and no separate avoid section', () => {
    toEquipment()
    expect(screen.getByText('Tap once if you have it, twice to never use it.')).toBeTruthy()
    expect(screen.queryByRole('heading', { name: /to avoid/ })).toBeNull()
    expect(screen.getByRole('button', { name: 'Select all' })).toBeTruthy()
  })

  it('cycles not owned, owned, avoid and back, naming each state and announcing it', () => {
    toEquipment()
    open(/Free Weights & Bars/)
    expect(chip('Barbell').getAttribute('aria-label')).toBe(
      'Barbell, not selected. Tap to mark have it',
    )
    expect(chip('Barbell').getAttribute('aria-pressed')).toBeNull()
    fireEvent.click(chip('Barbell'))
    expect(chip('Barbell').getAttribute('aria-label')).toBe(
      'Barbell, have it. Tap to mark never use',
    )
    expect(chip('Barbell').querySelector('svg')).not.toBeNull()
    expect(screen.getByRole('status').textContent).toBe('Barbell: have it')
    fireEvent.click(chip('Barbell'))
    expect(chip('Barbell').getAttribute('aria-label')).toContain(
      'never use. Tap to mark not selected',
    )
    expect(chip('Barbell').className).toContain('line-through')
    expect(chip('Barbell').className).toContain('border-dashed')
    expect(screen.getByRole('status').textContent).toBe('Barbell: never use')
    fireEvent.click(chip('Barbell'))
    expect(chip('Barbell').getAttribute('aria-label')).toContain('not selected')
  })

  it('counts per category and in total, and every chip is 44 px', () => {
    toEquipment()
    open(/Free Weights & Bars/)
    fireEvent.click(chip('Barbell'))
    fireEvent.click(chip('Dumbbells'))
    fireEvent.click(chip('Dumbbells'))
    expect(
      screen.getByRole('button', { name: /Free Weights & Bars 1 have · 1 avoid/ }),
    ).toBeTruthy()
    expect(totals()).toMatch(/^1 have · 1 avoid of \d+/)
    const chips = document.querySelectorAll('button[aria-label*="Tap to mark"]')
    expect(chips.length).toBeGreaterThan(3)
    for (const c of chips) expect(c.className).toContain('min-h-11')
  })

  it('a preset keeps avoid only for items it still owns, and None clears a category', () => {
    toEquipment()
    open(/Free Weights & Bars/)
    fireEvent.click(chip('Barbell'))
    fireEvent.click(chip('Barbell'))
    fireEvent.click(screen.getByRole('button', { name: 'Bodyweight only' }))
    expect(totals()).not.toContain('avoid')
    fireEvent.click(screen.getByRole('button', { name: 'Commercial gym' }))
    fireEvent.click(chip('Barbell'))
    expect(totals()).toContain('1 avoid')
    fireEvent.click(screen.getByRole('button', { name: 'Commercial gym' }))
    expect(totals()).toContain('1 avoid')
    fireEvent.click(screen.getByRole('button', { name: 'None' }))
    expect(totals()).not.toContain('avoid')
  })

  it('saves equipment as owned items (avoided included) and avoid_equipment as the avoided ones', async () => {
    vi.mocked(data.saveProfile).mockResolvedValue({ ok: true, data: null })
    form()
    fillAbout()
    next()
    fillSchedule()
    next()
    open(/Free Weights & Bars/)
    fireEvent.click(chip('Barbell'))
    fireEvent.click(chip('Dumbbells'))
    fireEvent.click(chip('Dumbbells'))
    next()
    fireEvent.click(screen.getByRole('button', { name: 'Save and continue' }))
    await settle()
    const payload = vi.mocked(data.saveProfile).mock.calls[0]?.[1] as {
      equipment: string[]
      avoid_equipment: string[]
    }
    expect([...payload.equipment].sort()).toEqual(['barbell', 'dumbbells'])
    expect(payload.avoid_equipment).toEqual(['dumbbells'])
  })

  it('with every item owned and avoided there is still one section and a scroll-free page', () => {
    toEquipment()
    fireEvent.click(screen.getByRole('button', { name: 'Select all' }))
    expect(document.querySelectorAll('h2')).toHaveLength(1)
    expect(document.querySelector('[data-avoid-list], [data-avoided-summary]')).toBeNull()
  })
})

describe('the draft', () => {
  it('survives a remount, on the same step', () => {
    const first = form()
    fillAbout()
    next()
    first.unmount()
    form()
    expect(screen.getByText(/Step 2 of 4/)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Back' }))
    expect((screen.getByRole('radio', { name: /Intermediate/ }) as HTMLInputElement).checked).toBe(
      true,
    )
  })

  it('is stored under the person, versioned, and not shared with another person', () => {
    const first = form({ userId: 'u1' })
    fillAbout()
    next()
    expect(JSON.parse(localStorage.getItem(draftKey('u1')) ?? '{}')).toMatchObject({
      v: 1,
      userId: 'u1',
      step: 1,
    })
    first.unmount()
    form({ userId: 'u2' })
    expect(screen.getByText(/Step 1 of 4/)).toBeTruthy()
    expect(localStorage.getItem(draftKey('u2'))).toBeNull()
  })

  it('ignores a draft that is damaged, from another version or another person', () => {
    for (const bad of [
      '{',
      JSON.stringify({ v: 2 }),
      JSON.stringify({ v: 1, userId: 'other', step: 1, values: EMPTY }),
      JSON.stringify({ v: 1, userId: 'u1', step: 9, values: EMPTY }),
    ]) {
      localStorage.setItem(draftKey('u1'), bad)
      const view = form()
      expect(screen.getByText(/Step 1 of 4/)).toBeTruthy()
      view.unmount()
    }
  })

  it('is cleared after a successful save and kept after a failed one', async () => {
    vi.mocked(data.saveProfile).mockResolvedValueOnce({
      ok: false,
      error: { kind: 'offline', message: 'x' },
    })
    form()
    fillAbout()
    next()
    fillSchedule()
    next()
    fillEquipment()
    next()
    fireEvent.click(screen.getByRole('button', { name: 'Save and continue' }))
    await settle()
    expect(localStorage.getItem(draftKey('u1'))).not.toBeNull()
    expect(screen.getByRole('alert').textContent).toMatch(/Could not reach/)
    vi.mocked(data.saveProfile).mockResolvedValueOnce({ ok: true, data: null })
    fireEvent.click(screen.getByRole('button', { name: 'Save and continue' }))
    await settle()
    expect(localStorage.getItem(draftKey('u1'))).toBeNull()
  })

  it('goes to the step of a field the server refuses', async () => {
    vi.mocked(data.saveProfile).mockResolvedValueOnce({
      ok: false,
      error: { kind: 'invalid_profile', message: 'x', fields: { session_minutes: 'Too long.' } },
    })
    form()
    fillAbout()
    next()
    fillSchedule()
    next()
    fillEquipment()
    next()
    fireEvent.click(screen.getByRole('button', { name: 'Save and continue' }))
    await settle()
    expect(screen.getByText(/Step 2 of 4/)).toBeTruthy()
    expect(screen.getByText('Too long.')).toBeTruthy()
  })

  it('stores nothing when there is no person, and nothing on the Preferences page', () => {
    form({ userId: undefined })
    fillAbout()
    cleanup()
    form({ updateOnly: true })
    fireEvent.input(screen.getByLabelText('Other remarks'), { target: { value: 'x' } })
    expect(localStorage.length).toBe(0)
  })
})

describe('the Preferences page', () => {
  it('shows the four sections on one page without the stepper', () => {
    form({ updateOnly: true })
    expect(screen.queryByRole('progressbar')).toBeNull()
    for (const name of ['About you', 'Schedule', /Your equipment/, 'Health and notes']) {
      expect(screen.getByRole('heading', { name })).toBeTruthy()
    }
  })
})

void act
