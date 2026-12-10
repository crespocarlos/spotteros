import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/preact'
import { useState } from 'preact/hooks'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Collapsible, chevronClass, collapsibleTrigger } from './Collapsible'

afterEach(cleanup)

const Harness = ({ onMount }: { onMount: () => void }) => {
  const [open, setOpen] = useState(false)
  return (
    <>
      <button type="button" {...collapsibleTrigger(open, 'panel')} onClick={() => setOpen(!open)}>
        Details
      </button>
      <Collapsible open={open} id="panel">
        <Heavy onMount={onMount} />
      </Collapsible>
    </>
  )
}
const Heavy = ({ onMount }: { onMount: () => void }) => {
  onMount()
  return <p>the content</p>
}

describe('Collapsible', () => {
  it('toggles aria-expanded on the trigger and inert and aria-hidden on the content', async () => {
    const { container } = render(<Harness onMount={() => {}} />)
    const trigger = screen.getByRole('button', { name: 'Details' })
    const panel = container.querySelector('#panel') as HTMLElement
    const inner = panel.firstElementChild as HTMLElement
    expect(trigger.getAttribute('aria-expanded')).toBe('false')
    expect(trigger.getAttribute('aria-controls')).toBe('panel')
    expect(panel.dataset.open).toBe('false')
    expect(inner.hasAttribute('inert')).toBe(true)
    expect(inner.getAttribute('aria-hidden')).toBe('true')
    fireEvent.click(trigger)
    expect(trigger.getAttribute('aria-expanded')).toBe('true')
    // Cold first open: the content mounts now and the track opens one frame later.
    await waitFor(() => expect(panel.dataset.open).toBe('true'))
    expect(inner.hasAttribute('inert')).toBe(false)
    expect(inner.getAttribute('aria-hidden')).toBe('false')
    fireEvent.click(trigger)
    expect(trigger.getAttribute('aria-expanded')).toBe('false')
    expect(inner.hasAttribute('inert')).toBe(true)
  })

  it('renders heavy content on the first expand and keeps it mounted afterwards', () => {
    const onMount = vi.fn()
    render(<Harness onMount={onMount} />)
    expect(screen.queryByText('the content')).toBeNull()
    expect(onMount).not.toHaveBeenCalled()
    const trigger = screen.getByRole('button', { name: 'Details' })
    fireEvent.click(trigger)
    expect(screen.getByText('the content')).toBeTruthy()
    fireEvent.click(trigger)
    // Closed again: still in the tree (so it animates shut and keeps its state), but inert.
    expect(screen.getByText('the content').closest('[inert]')).not.toBeNull()
  })

  it('mounts warmed content before aria-expanded turns true, and opens in the same render', () => {
    const events: string[] = []
    const Spy = () => {
      useState(() => events.push('mounted'))
      return <p>the content</p>
    }
    const WarmHarness = () => {
      const [open, setOpen] = useState(false)
      const [warm, setWarm] = useState(false)
      return (
        <>
          <button
            type="button"
            {...collapsibleTrigger(open, 'w')}
            onPointerDown={() => setWarm(true)}
            onClick={() => {
              events.push('expanded')
              setOpen(true)
            }}
          >
            Open
          </button>
          <Collapsible open={open} id="w" warm={warm}>
            <Spy />
          </Collapsible>
        </>
      )
    }
    const { container } = render(<WarmHarness />)
    expect(events).toEqual([])
    const trigger = screen.getByRole('button', { name: 'Open' })
    fireEvent.pointerDown(trigger)
    expect(events).toEqual(['mounted'])
    expect(trigger.getAttribute('aria-expanded')).toBe('false')
    expect((container.querySelector('#w') as HTMLElement).dataset.open).toBe('false')
    fireEvent.click(trigger)
    expect(events).toEqual(['mounted', 'expanded'])
    expect(trigger.getAttribute('aria-expanded')).toBe('true')
    expect((container.querySelector('#w') as HTMLElement).dataset.open).toBe('true')
  })

  it('on a cold open mounts the content first and starts the animation a frame later', async () => {
    const { container } = render(<Harness onMount={() => {}} />)
    fireEvent.click(screen.getByRole('button', { name: 'Details' }))
    const panel = container.querySelector('#panel') as HTMLElement
    expect(screen.getByText('the content')).toBeTruthy()
    expect(panel.dataset.open).toBe('false')
    await waitFor(() => expect(panel.dataset.open).toBe('true'))
  })

  it('holds will-change only while the transition runs, and releases it at transitionend', async () => {
    const { container } = render(<Harness onMount={() => {}} />)
    const panel = container.querySelector('#panel') as HTMLElement
    expect(panel.style.willChange).toBe('')
    fireEvent.click(screen.getByRole('button', { name: 'Details' }))
    await waitFor(() => expect(panel.style.willChange).toContain('opacity'))
    await waitFor(() => expect(panel.dataset.open).toBe('true'))
    fireEvent.transitionEnd(panel)
    expect(panel.style.willChange).toBe('')
  })

  it('draws its content at once when it is not lazy', () => {
    render(
      <Collapsible open={false} id="x" lazy={false}>
        <p>eager</p>
      </Collapsible>,
    )
    expect(screen.getByText('eager')).toBeTruthy()
  })

  it('turns the chevron with a transform in the base duration', () => {
    expect(chevronClass(true)).toContain('rotate-180')
    expect(chevronClass(false)).not.toContain('rotate-180')
    expect(chevronClass(false)).toContain('transition-transform')
    expect(chevronClass(false)).toContain('duration-(--duration-base)')
  })

  it('marks each open for the DevTools Performance panel (development builds only)', async () => {
    const mark = vi.spyOn(performance, 'mark')
    render(<Harness onMount={() => {}} />)
    fireEvent.click(screen.getByRole('button', { name: 'Details' }))
    await waitFor(() => expect(mark).toHaveBeenCalledWith('collapsible:open'))
    mark.mockRestore()
  })

  it('animates through the stylesheet only (styles/motion.test.ts checks the CSS and reduced motion)', () => {
    const { container } = render(
      <Collapsible open id="y">
        <p>x</p>
      </Collapsible>,
    )
    // Nothing is measured or animated from script: no inline style at all.
    expect(container.querySelector('#y')?.getAttribute('style')).toBeNull()
  })
})

// Every expandable area in the app must open through Collapsible: this lists the files that have
// an expand/collapse control and checks each one imports it (and that no native <details> is left).
const sources = import.meta.glob<string>('../**/*.tsx', {
  query: '?raw',
  import: 'default',
  eager: true,
})

describe('every expandable area uses Collapsible', () => {
  const files = Object.keys(sources)
    .filter((f) => !f.endsWith('.test.tsx'))
    .map((f) => f.replace('../', ''))
  const read = (f: string): string => sources[`../${f}`] ?? ''
  // The areas that expand today, by file: Show exercises (Today hero and rows, Plan rows), the
  // glossary in Settings, the avoid-equipment disclosure in the Preferences form and onboarding.
  const AREAS = [
    'components/DayCard.tsx',
    'components/DaySummary.tsx',
    'components/ExerciseCard.tsx',
    'components/SettingsSheet.tsx',
    'components/WorkoutList.tsx',
    'components/onboarding/EquipmentStep.tsx',
  ]

  it.each(AREAS)('%s opens its panel with Collapsible', (area) => {
    const text = read(area)
    expect(text).toMatch(/ui\/Collapsible'/)
    expect(text).toMatch(/<Collapsible\b/)
  })

  it('any other file with an expand control is the trigger of one, or is listed here', () => {
    const TRIGGER_ONLY = [
      'ui/ListRow.tsx',
      'ui/Collapsible.tsx',
      'components/SetsPanel.tsx', // the quiet Edit a set toggle inside the editor sheet
    ]
    const offenders = files
      .filter((f) => /aria-expanded|collapsibleTrigger|<details/.test(read(f)))
      .filter((f) => !AREAS.includes(f) && !TRIGGER_ONLY.includes(f))
    expect(offenders).toEqual([])
  })

  it('has no native <details> left', () => {
    expect(files.filter((f) => /<details\b/.test(read(f)))).toEqual([])
  })
})
