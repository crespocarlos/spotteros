import { act, cleanup, fireEvent, render, screen } from '@testing-library/preact'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { data } from '../data'
import { exerciseApi } from '../exerciseApi'
import { logger } from '../logger'
import { resetEntries } from '../nav'
import { closeSheet, openSheet, resetSheets, SHEET_TITLE_ID } from '../sheets'
import { type FakeHistory, installFakeHistory, settle } from '../testing/fakeHistory'
import type { Day, Exercise } from '../types'
import { SHEET_EXIT_MS } from '../utils/motion'
import { DayCard } from './DayCard'
import { SheetHost } from './SheetHost'

let fake: FakeHistory

beforeEach(() => {
  fake = installFakeHistory()
  localStorage.clear()
})

afterEach(() => {
  vi.useRealTimers()
  cleanup()
  resetSheets()
  resetEntries()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

const day = (n: number): Day => ({
  title: `Day ${n}`,
  coach_brief: `Brief ${n}`,
  exercises: [{ name: `Squat ${n}`, prescription: '3 / 8', rest: '90s' }],
})

const flush = settle

describe('SheetHost', () => {
  it('keeps one dialog in the DOM with 28 day cards rendered', () => {
    const { container } = render(
      <div>
        {Array.from({ length: 28 }, (_, i) => (
          <DayCard
            key={i}
            day={day(i)}
            dayIdx={i}
            activeDay={null}
            isRecommended={false}
            log={{}}
            logLastDone={{}}
            logReady
            saving={false}
            storageKey="workout_1"
            onStart={() => {}}
            onReset={() => {}}
            onDone={() => {}}
            onRestStart={() => {}}
            onRestCancel={() => {}}
          />
        ))}
        <SheetHost />
      </div>,
    )
    expect(container.querySelectorAll('dialog')).toHaveLength(1)
    expect(screen.getAllByText('Start')).toHaveLength(28)
  })

  it('opens the coach brief from a card and pops its entry when closed by its button', async () => {
    const { container } = render(
      <div>
        <DayCard
          day={day(1)}
          dayIdx={0}
          activeDay={0}
          isRecommended={false}
          log={{}}
          logLastDone={{}}
          logReady
          saving={false}
          storageKey="workout_1"
          onStart={() => {}}
          onReset={() => {}}
          onDone={() => {}}
          onRestStart={() => {}}
          onRestCancel={() => {}}
        />
        <SheetHost />
      </div>,
    )
    fireEvent.click(screen.getByText(/Coach's brief/, { selector: 'button' }))
    await flush()
    expect(screen.getByText('Brief 1')).toBeTruthy()
    expect(container.querySelector('dialog')?.open).toBe(true)
    expect(fake.index).toBe(1)

    fireEvent.click(screen.getByText('Close'))
    await flush()
    expect(container.querySelector('dialog')?.open).toBe(false)
    expect(fake.index).toBe(0)
  })

  it('pops its entry on Escape and on the backdrop, each time exactly one', async () => {
    const { container } = render(<SheetHost />)
    act(() => openSheet('brief', { day: day(2) }))
    await flush()
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    expect(fake.index).toBe(1)
    fireEvent.keyDown(container.querySelector('dialog') as HTMLDialogElement, { key: 'Escape' })
    await flush()
    expect(fake.index).toBe(0)

    act(() => openSheet('brief', { day: day(2) }))
    await flush()
    expect(fake.index).toBe(1)
    fireEvent.click(container.querySelector('dialog > div') as HTMLElement)
    await flush()
    expect(fake.index).toBe(0)
    expect(fake.length).toBe(2)
  })

  it('closes on Back without pushing or popping anything else', async () => {
    const { container } = render(<SheetHost />)
    act(() => openSheet('brief', { day: day(2) }))
    await flush()
    fake.back()
    await flush()
    expect(container.querySelector('dialog')?.open).toBe(false)
    expect(fake.index).toBe(0)
  })

  it('shows another slot in the same dialog and runs the dismiss callback only on dismissal', async () => {
    const dismiss = vi.fn()
    const { container } = render(<SheetHost />)
    act(() => openSheet('brief', { day: day(1) }, dismiss))
    await flush()
    act(() => closeSheet())
    await flush()
    expect(dismiss).not.toHaveBeenCalled()

    act(() => openSheet('endWorkout', { onSave: () => {}, onDiscard: () => {} }, dismiss))
    await flush()
    expect(container.querySelectorAll('dialog')).toHaveLength(1)
    fireEvent.keyDown(container.querySelector('dialog') as HTMLDialogElement, { key: 'Escape' })
    await flush()
    expect(dismiss).toHaveBeenCalledTimes(1)
  })

  it('the settings sheet scrolls inside a panel capped at about 90 percent, keeping the safe-area padding', async () => {
    const { container } = render(<SheetHost />)
    act(() =>
      openSheet('settings', {
        name: 'Ana',
        email: 'a@b.c',
        onPreferences: () => {},
        onPrivacy: () => {},
        onAdmin: () => {},
        onAccount: () => {},
        onExcluded: () => {},
        onSignOut: () => {},
      }),
    )
    await flush()
    const panel = container.querySelector('.sheet-panel') as HTMLElement
    expect(panel.className).toContain('max-h-[90dvh]')
    expect(panel.className).toContain('overflow-y-auto')
    expect(panel.className).toContain('sheet-pad')
  })

  it('keeps the content drawn while the sheet slides out, then drops it; the entry pops once', async () => {
    vi.stubGlobal('matchMedia', () => ({ matches: false }))
    vi.stubGlobal('CSS', { supports: () => true })
    vi.stubGlobal('CSSStartingStyleRule', class {})
    const { container } = render(<SheetHost />)
    act(() => openSheet('brief', { day: day(2) }))
    await flush()
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    expect(fake.index).toBe(1)
    fireEvent.keyDown(container.querySelector('dialog') as HTMLDialogElement, { key: 'Escape' })
    await flush()
    // The dialog state and the history entry are already closed; the panel is still drawn.
    expect(container.querySelector('dialog')?.open).toBe(false)
    expect(fake.index).toBe(0)
    expect(screen.queryByText('Brief 2')).not.toBeNull()
    // Short of the exit duration it is still drawn; past it, it is gone (fake timers, no sleeping).
    act(() => {
      vi.advanceTimersByTime(SHEET_EXIT_MS - 50)
    })
    expect(screen.queryByText('Brief 2')).not.toBeNull()
    act(() => {
      vi.advanceTimersByTime(50)
    })
    expect(screen.queryByText('Brief 2')).toBeNull()
    expect(fake.length).toBe(2)
  })

  it('every sheet opens at the top of its panel, also one that replaces another in place', async () => {
    const { container } = render(<SheetHost />)
    const panel = container.querySelector('.sheet-panel') as HTMLElement
    const dlg = container.querySelector('dialog') as HTMLDialogElement
    act(() => openSheet('brief', { day: day(1) }))
    await flush()
    panel.scrollTop = 120
    expect(panel.scrollTop).toBe(120)
    act(() => closeSheet())
    await flush()
    // The panel is the same element for every sheet: WebKit keeps its scroll while it is closed,
    // and its `showModal` scrolls the first control it focuses into view.
    const showModal = dlg.showModal.bind(dlg)
    vi.spyOn(dlg, 'showModal').mockImplementation(() => {
      showModal()
      panel.scrollTop = 300
    })
    act(() => openSheet('brief', { day: day(2) }))
    await flush()
    expect(dlg.open).toBe(true)
    expect(panel.scrollTop).toBe(0)
    panel.scrollTop = 80
    // How to -> Feedback replaces the content without closing.
    act(() => openSheet('endWorkout', { onSave: () => {}, onDiscard: () => {} }))
    await flush()
    expect(panel.scrollTop).toBe(0)
  })

  it('the dialog is named by the open sheet title (How to, Feedback) and the panel takes the focus', async () => {
    vi.spyOn(data, 'readCachedGuidance').mockReturnValue(null)
    vi.spyOn(data, 'loadGuidance').mockResolvedValue({ ok: false, error: { kind: 'offline' } })
    vi.spyOn(exerciseApi, 'loadExclusions').mockResolvedValue({ ok: true, data: [] })
    const { container } = render(<SheetHost />)
    const exercise = day(1).exercises[0] as Exercise
    act(() => openSheet('guidance', { exercise }))
    await flush()
    expect(await screen.findByRole('dialog', { name: 'Squat 1' })).toBeTruthy()
    expect(document.activeElement).toBe(container.querySelector('.sheet-panel'))

    act(() =>
      openSheet('exerciseOptions', {
        exercise,
        blockId: 1,
        dayIds: [],
        swapLocked: null,
        onChanged: () => {},
        onFailure: () => false,
        onNotice: () => {},
      }),
    )
    await flush()
    expect(await screen.findByRole('heading', { name: 'Squat 1' })).toBeTruthy()
    expect(screen.getByRole('dialog', { name: 'Squat 1' })).toBeTruthy()
    expect(container.querySelectorAll(`#${SHEET_TITLE_ID}`)).toHaveLength(1)
  })

  it('a dialog the browser closes itself (Android Back, a close request) dismisses the sheet, and the next one opens', async () => {
    const dismiss = vi.fn()
    const warn = vi.spyOn(logger, 'warn').mockImplementation(() => {})
    const { container } = render(<SheetHost />)
    const dlg = container.querySelector('dialog') as HTMLDialogElement
    act(() => openSheet('brief', { day: day(1) }, dismiss))
    await flush()
    expect(fake.index).toBe(1)
    // A close request closes a modal dialog in the browser itself, with no history step.
    act(() => dlg.close())
    await flush()
    expect(dismiss).toHaveBeenCalledTimes(1)
    expect(warn).toHaveBeenCalledWith('sheet', expect.any(String))
    expect(fake.index).toBe(0)

    act(() => openSheet('brief', { day: day(2) }))
    await flush()
    expect(dlg.open).toBe(true)
    expect(screen.getByText('Brief 2')).toBeTruthy()
    expect(fake.index).toBe(1)
    fake.back()
    await flush()
    expect(dlg.open).toBe(false)
    expect(fake.index).toBe(0)
    expect(fake.length).toBe(2)
  })
})
