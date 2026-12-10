import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/preact'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { data } from '../data'
import { resetEntries } from '../nav'
import { openSheet, resetSheets } from '../sheets'
import { type FakeHistory, installFakeHistory, settle } from '../testing/fakeHistory'
import type { Exercise, Guidance } from '../types'
import { GuidanceSheet } from './GuidanceSheet'
import { SheetHost } from './SheetHost'

const guidance = (patch: Partial<Guidance> = {}): Guidance => ({
  status: 'draft',
  summary: 'A press lying on a bench.',
  setup: ['Lie back on the bench.', 'Plant your feet.'],
  steps: ['Lower the bar.', 'Press it up.', 'Re-rack it.'],
  mistakes: ['Bouncing the bar.', 'Lifting the hips.'],
  breathing: 'Breathe in on the way down.',
  safety: 'Stop if you feel sharp pain.',
  find_it: 'The bench station by the racks.',
  search_terms: ['bench press'],
  alternatives: [
    { id: 'push-up', name: 'Push-up' },
    { id: 'machine-chest-press', name: 'Machine Chest Press' },
  ],
  videos: [],
  ...patch,
})

const exercise = (patch: Partial<Exercise> = {}): Exercise => ({
  id: 'flat-barbell-bench-press',
  name: 'Flat Barbell Bench Press',
  prescription: '4 / 6 to 8',
  rest: '120s',
  machine: 'Barbell + Adjustable Bench',
  cues: 'Lower to the chest. Press up.',
  muscle_groups: ['Chest'],
  secondary_muscles: ['Triceps', 'Front-Delts'],
  ...patch,
})

/** The exercise without some optional fields (a block saved before they existed). */
const without = (e: Exercise, ...keys: (keyof Exercise)[]): Exercise => {
  const copy = { ...e }
  for (const key of keys) delete copy[key]
  return copy
}

const VIDEO = {
  id: 'dQw4w9WgXcQ',
  title: 'Bench press form',
  channel: 'A Channel',
  verified_by: 'reviewer',
  verified_at: '2026-12-01',
  start_s: 12,
}

/** What the table answers for the sheet: the guidance of one exercise, or nothing. */
const answer = (g: Guidance | null, id = 'flat-barbell-bench-press') => {
  const items = g ? { [id]: g } : {}
  vi.spyOn(data, 'readCachedGuidance').mockReturnValue(
    g ? { version: 'v1', items, partial: false } : null,
  )
  vi.spyOn(data, 'loadGuidance').mockResolvedValue({
    ok: true,
    data: { items, version: g ? 'v1' : null, stale: false },
  })
}

let fake: FakeHistory
beforeEach(() => {
  fake = installFakeHistory()
  localStorage.clear()
})
afterEach(() => {
  cleanup()
  resetSheets()
  resetEntries()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

const show = async (e: Exercise = exercise()) => {
  const onClose = vi.fn()
  const view = render(<GuidanceSheet exercise={e} onClose={onClose} />)
  await act(async () => {
    await settle()
  })
  return { ...view, onClose }
}

const heading = (name: string) => screen.queryByRole('heading', { name })

describe('GuidanceSheet with guidance', () => {
  it('shows muscles, where to find it, numbered set up and steps, mistakes, breathing, safety and alternatives', async () => {
    answer(guidance())
    await show()
    expect(screen.getByRole('heading', { name: 'Flat Barbell Bench Press' })).toBeTruthy()
    expect(screen.getByText('A press lying on a bench.')).toBeTruthy()
    expect(screen.getByText('chest')).toBeTruthy()
    expect(screen.getByText(/triceps, front delts/)).toBeTruthy()
    expect(screen.getByText('The bench station by the racks.')).toBeTruthy()
    expect(screen.getByText('Equipment: Barbell + Adjustable Bench')).toBeTruthy()
    for (const title of ['Set up', 'Steps']) {
      const section = heading(title)?.parentElement as HTMLElement
      expect(section.querySelector('ol')?.querySelectorAll('li').length).toBeGreaterThan(1)
    }
    expect(screen.getByText('Lower the bar.')).toBeTruthy()
    const mistakes = heading('Common mistakes')?.parentElement as HTMLElement
    expect(within(mistakes).getByText('Bouncing the bar.')).toBeTruthy()
    expect(screen.getByText('Breathe in on the way down.')).toBeTruthy()
    expect(screen.getByText('Stop if you feel sharp pain.')).toBeTruthy()
    const alts = heading('Alternatives')?.parentElement as HTMLElement
    expect(within(alts).getByText('Push-up')).toBeTruthy()
    expect(within(alts).getByText('Machine Chest Press')).toBeTruthy()
    expect(within(alts).getByText('These train similar muscles in a different way.')).toBeTruthy()
  })

  it('offers Feedback beside Close only when given, and an alternative opened from it has none', async () => {
    answer(guidance())
    const onOptions = vi.fn()
    render(<GuidanceSheet exercise={exercise()} onOptions={onOptions} onClose={() => {}} />)
    await act(async () => {
      await settle()
    })
    const button = screen.getByRole('button', { name: 'Feedback' })
    expect(button.className).toContain('min-h-11')
    expect(screen.queryByRole('button', { name: /Options/ })).toBeNull()
    fireEvent.click(button)
    expect(onOptions).toHaveBeenCalledOnce()
    cleanup()
    await show()
    expect(screen.queryByRole('button', { name: 'Feedback' })).toBeNull()
    expect(screen.getByRole('button', { name: 'Close' })).toBeTruthy()
  })

  it('shows the real bank names of the alternatives; one with guidance is a button that opens its sheet', async () => {
    const push = guidance({ summary: 'A push-up.' })
    const items = { 'flat-barbell-bench-press': guidance(), 'push-up': push }
    vi.spyOn(data, 'readCachedGuidance').mockReturnValue({ version: 'v1', items, partial: false })
    vi.spyOn(data, 'loadGuidance').mockResolvedValue({
      ok: true,
      data: { items, version: 'v1', stale: false },
    })
    const { container } = render(<SheetHost />)
    act(() => openSheet('guidance', { exercise: exercise() }))
    const alts = (await screen.findByText('Alternatives')).parentElement as HTMLElement
    // No guidance for this one: plain text, not a button.
    expect(within(alts).queryByRole('button', { name: 'Machine Chest Press' })).toBeNull()
    expect(within(alts).getByText('Machine Chest Press')).toBeTruthy()
    fireEvent.click(within(alts).getByRole('button', { name: 'Push-up' }))
    expect(await screen.findByText('A push-up.')).toBeTruthy()
    expect(container.querySelector('h2')?.textContent).toBe('Push-up')
  })

  it('marks a find-it line that needs a check, and only that one', async () => {
    answer(guidance({ needs_review: true }))
    const { unmount } = await show()
    const where = heading('Where to find it')?.parentElement as HTMLElement
    expect(within(where).getByText('Check this against your gym')).toBeTruthy()
    unmount()
    answer(guidance())
    await show()
    expect(screen.queryByText('Check this against your gym')).toBeNull()
  })

  it('hides every section that has no data, so none renders empty', async () => {
    answer(
      guidance({
        setup: [],
        steps: [],
        mistakes: [],
        breathing: '',
        safety: '',
        find_it: '',
        summary: '',
        alternatives: [],
      }),
    )
    await show(without(exercise(), 'machine', 'muscle_groups', 'secondary_muscles'))
    for (const title of [
      'Set up',
      'Steps',
      'Common mistakes',
      'Breathing',
      'Safety',
      'Where to find it',
      'Alternatives',
      'Muscles worked',
    ]) {
      expect(heading(title), title).toBeNull()
    }
    // Every heading that is drawn has something under it.
    for (const h of document.querySelectorAll('h3')) {
      expect((h.parentElement?.textContent ?? '').length).toBeGreaterThan(
        (h.textContent ?? '').length,
      )
    }
  })

  it('says what draft means, only while the status is draft', async () => {
    const note =
      /Written by the app, not yet checked by a coach\. Stop and ask someone in the gym if you are unsure\./
    answer(guidance({ status: 'draft' }))
    const { unmount } = await show()
    expect(screen.getByText(note)).toBeTruthy()
    expect(screen.queryByText('Draft guidance')).toBeNull()
    unmount()
    answer(guidance({ status: 'reviewed' }))
    await show()
    expect(screen.queryByText(note)).toBeNull()
  })

  it('uses the copy on the device at once and the Close button closes', async () => {
    answer(guidance())
    const { onClose } = await show()
    fireEvent.click(screen.getByRole('button', { name: 'Close' }))
    expect(onClose).toHaveBeenCalledTimes(1)
  })
})

describe('GuidanceSheet without guidance', () => {
  it('falls back to the cues and the equipment label, with no draft badge', async () => {
    answer(null)
    await show()
    expect(screen.getByText('Barbell + Adjustable Bench')).toBeTruthy()
    expect(screen.getByText('Lower to the chest. Press up.')).toBeTruthy()
    expect(screen.queryByText(/Written by the app/)).toBeNull()
    expect(screen.getByText(/not available yet for this exercise/)).toBeTruthy()
    expect(heading('Steps')).toBeNull()
    expect(heading('Safety')).toBeNull()
  })

  it('shows a loading line, not the cues, while nothing is on the device and the table is asked', async () => {
    vi.spyOn(data, 'readCachedGuidance').mockReturnValue(null)
    let release: (v: Awaited<ReturnType<typeof data.loadGuidance>>) => void = () => {}
    vi.spyOn(data, 'loadGuidance').mockReturnValue(new Promise((r) => (release = r)))
    render(<GuidanceSheet exercise={exercise()} onClose={() => {}} />)
    expect(await screen.findByText('Loading how to…')).toBeTruthy()
    expect(screen.queryByText('Lower to the chest. Press up.')).toBeNull()
    await act(async () => {
      release({
        ok: true,
        data: { items: { 'flat-barbell-bench-press': guidance() }, version: 'v1', stale: false },
      })
      await settle()
    })
    expect(screen.queryByText('Loading how to…')).toBeNull()
    expect(screen.getByText('A press lying on a bench.')).toBeTruthy()
  })
  it('still answers when the table cannot be reached', async () => {
    vi.spyOn(data, 'readCachedGuidance').mockReturnValue(null)
    vi.spyOn(data, 'loadGuidance').mockResolvedValue({ ok: false, error: { kind: 'offline' } })
    await show()
    expect(screen.getByText('Lower to the chest. Press up.')).toBeTruthy()
    expect(screen.getByText(/needs a connection the first time/)).toBeTruthy()
    expect(screen.getByText('Search YouTube')).toBeTruthy()
  })

  it('finds an old block exercise (no id) by name through the generated map', async () => {
    const g = guidance({ summary: 'Found by name.' })
    vi.spyOn(data, 'readCachedGuidance').mockReturnValue(null)
    vi.spyOn(data, 'loadGuidance').mockResolvedValue({
      ok: true,
      data: { items: { 'flat-barbell-bench-press': g }, version: 'v1', stale: false },
    })
    await show(without(exercise(), 'id'))
    expect(await screen.findByText('Found by name.')).toBeTruthy()
  })
})

describe('videos', () => {
  it('with no verified video, offers an honest search with the name and equipment, in a new tab', async () => {
    answer(guidance({ videos: [] }))
    await show()
    const link = screen.getByRole('link', { name: 'Search YouTube' }) as HTMLAnchorElement
    const url = new URL(link.href)
    expect(url.origin).toBe('https://www.youtube.com')
    expect(url.pathname).toBe('/results')
    expect(url.searchParams.get('search_query')).toBe('Flat Barbell Bench Press Barbell')
    expect(link.target).toBe('_blank')
    expect(link.rel).toBe('noopener noreferrer')
    expect(
      screen.getByText(
        /This is a search for “Flat Barbell Bench Press Barbell”, not a checked video\./,
      ),
    ).toBeTruthy()
    expect(document.querySelector('iframe')).toBeNull()
  })

  it('a verified video loads nothing until tapped, says so, then embeds from youtube-nocookie.com', async () => {
    answer(guidance({ videos: [VIDEO] }))
    await show()
    expect(document.querySelector('iframe')).toBeNull()
    expect(
      screen.getByText(/Playing loads YouTube, which may set cookies and see your IP address\./),
    ).toBeTruthy()
    expect(screen.queryByText('Search YouTube')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: /Play video/ }))
    const frame = document.querySelector('iframe') as HTMLIFrameElement
    expect(frame.src).toBe('https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?rel=0&start=12')
    expect(frame.getAttribute('title')).toContain('Bench press form')
    expect(screen.queryByText(/Playing loads YouTube/)).toBeNull()
    const open = screen.getByRole('link', { name: 'Open on YouTube' }) as HTMLAnchorElement
    expect(open.href).toBe('https://www.youtube.com/watch?v=dQw4w9WgXcQ&start=12')
    expect(open.target).toBe('_blank')
    expect(open.rel).toBe('noopener noreferrer')
  })

  it('never navigates the installed window away', async () => {
    const open = vi.fn()
    vi.stubGlobal('open', open)
    answer(guidance({ videos: [VIDEO] }))
    await show()
    fireEvent.click(screen.getByRole('button', { name: /Play video/ }))
    fireEvent.click(screen.getByRole('link', { name: 'Open on YouTube' }))
    expect(open).not.toHaveBeenCalled()
  })

  it('only an https YouTube link from the block is used; anything else becomes the search', async () => {
    answer(null)
    const { unmount } = await show(exercise({ youtube_url: 'https://youtu.be/dQw4w9WgXcQ' }))
    expect(
      (screen.getByRole('link', { name: 'Open on YouTube (not checked)' }) as HTMLAnchorElement)
        .href,
    ).toBe('https://youtu.be/dQw4w9WgXcQ')
    unmount()
    for (const bad of [
      'http://www.youtube.com/watch?v=x',
      'javascript:alert(1)',
      'https://youtube.com.evil.example/watch?v=x',
    ]) {
      answer(null)
      const view = await show(exercise({ youtube_url: bad }))
      expect(screen.queryByRole('link', { name: /not checked/ }), bad).toBeNull()
      expect(screen.getByRole('link', { name: 'Search YouTube' })).toBeTruthy()
      view.unmount()
    }
  })
})

describe('the sheet from the shared host', () => {
  it('opens as a lazy chunk in the one dialog with a scrolling panel and one history entry', async () => {
    answer(guidance())
    const { container } = render(<SheetHost />)
    const before = fake.length
    act(() => openSheet('guidance', { exercise: exercise() }))
    expect(await screen.findByText('The bench station by the racks.')).toBeTruthy()
    expect(container.querySelectorAll('dialog')).toHaveLength(1)
    expect(container.querySelector('dialog [class*="overflow-y-auto"]')).toBeTruthy()
    expect(fake.length).toBe(before + 1)
  })
})
