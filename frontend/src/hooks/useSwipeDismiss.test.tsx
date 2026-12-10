import { cleanup, fireEvent, render } from '@testing-library/preact'
import { useState } from 'preact/hooks'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { BottomSheet } from '../components/BottomSheet'
import { resetEntries } from '../nav'
import { type FakeHistory, installFakeHistory, settle } from '../testing/fakeHistory'

let fake: FakeHistory
let now = 0

beforeEach(() => {
  fake = installFakeHistory()
  now = 0
  vi.spyOn(performance, 'now').mockImplementation(() => now)
})

afterEach(() => {
  cleanup()
  resetEntries()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

const HEIGHT = 400

// The parent owns `isOpen`, as SheetHost does: closing sets it false.
const Harness = ({ onClose }: { onClose: () => void }) => {
  const [open, setOpen] = useState(true)
  return (
    <BottomSheet
      isOpen={open}
      onClose={() => {
        setOpen(false)
        onClose()
      }}
    >
      <button type="button">inside</button>
    </BottomSheet>
  )
}

const setup = (onClose = vi.fn()) => {
  const view = render(<Harness onClose={onClose} />)
  const panel = view.container.querySelector('.sheet-panel') as HTMLElement
  vi.spyOn(panel, 'getBoundingClientRect').mockReturnValue({ height: HEIGHT } as DOMRect)
  const handle = panel.querySelector('.touch-none') as HTMLElement
  return { ...view, panel, handle, onClose }
}

const drag = (target: Element, moves: [number, number][], up?: number): void => {
  fireEvent.pointerDown(target, { pointerId: 1, clientY: 100 })
  for (const [y, t] of moves) {
    now = t
    fireEvent.pointerMove(target, { pointerId: 1, clientY: y })
  }
  fireEvent.pointerUp(target, { pointerId: 1, clientY: up ?? moves[moves.length - 1]?.[0] ?? 100 })
}

describe('swipe to dismiss on a sheet', () => {
  it('puts touch-action none on the handle only', () => {
    const { panel, handle } = setup()
    expect(handle.classList.contains('touch-none')).toBe(true)
    expect(panel.classList.contains('touch-none')).toBe(false)
  })

  it('follows the pointer with a transform only', () => {
    const { panel, handle } = setup()
    fireEvent.pointerDown(handle, { pointerId: 1, clientY: 100 })
    now = 50
    fireEvent.pointerMove(handle, { pointerId: 1, clientY: 160 })
    expect(panel.style.transform).toBe('translateY(60px)')
    expect(panel.style.top).toBe('')
    expect(panel.style.height).toBe('')
  })

  it('dismisses past 35 percent of the height, once, and pops the entry once', async () => {
    const { handle, onClose, container } = setup()
    expect(fake.index).toBe(1)
    drag(handle, [
      [160, 200],
      [250, 600],
    ]) // 150 px of 400, slow
    expect(onClose).toHaveBeenCalledTimes(1)
    expect(container.querySelector('dialog')?.open).toBe(false)
    await settle()
    expect(fake.index).toBe(0)
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('dismisses on a fast flick that is short', () => {
    const { handle, onClose } = setup()
    drag(handle, [
      [110, 0],
      [150, 60],
    ]) // 50 px in 60 ms
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('springs back below the threshold and keeps the sheet open', () => {
    const { handle, panel, onClose, container } = setup()
    drag(handle, [
      [130, 300],
      [160, 700],
    ]) // 60 px, slow
    expect(onClose).not.toHaveBeenCalled()
    expect(panel.style.transform).toBe('')
    expect(panel.style.transition).toContain('transform')
    expect(container.querySelector('dialog')?.open).toBe(true)
  })

  it('is instant under reduced motion: the spring back has no transition', () => {
    vi.stubGlobal('matchMedia', () => ({ matches: true }))
    const { handle, panel } = setup()
    drag(handle, [
      [130, 300],
      [160, 700],
    ])
    expect(panel.style.transform).toBe('')
    expect(panel.style.transition).toBe('none')
  })

  it('ignores a drag that starts in a region scrolled away from its top, and allows it at the top', () => {
    const { panel, onClose } = setup()
    const body = document.createElement('div')
    body.style.overflowY = 'auto'
    Object.defineProperty(body, 'scrollHeight', { value: 900 })
    Object.defineProperty(body, 'clientHeight', { value: 300 })
    panel.appendChild(body)
    body.scrollTop = 40
    drag(body, [[300, 200]])
    expect(onClose).not.toHaveBeenCalled()
    expect(panel.style.transform).toBe('')
    body.scrollTop = 0
    drag(body, [[300, 200]])
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('a tap that never moves changes nothing and does not swallow the click', () => {
    const { panel, container, onClose } = setup()
    fireEvent.pointerDown(panel, { pointerId: 1, clientY: 100 })
    fireEvent.pointerUp(panel, { pointerId: 1, clientY: 100 })
    expect(panel.style.transform).toBe('')
    expect(container.querySelector('dialog')?.open).toBe(true)
    expect(onClose).not.toHaveBeenCalled()
  })

  it('a cancelled pointer springs back', () => {
    const { handle, panel, onClose } = setup()
    fireEvent.pointerDown(handle, { pointerId: 1, clientY: 100 })
    now = 100
    fireEvent.pointerMove(handle, { pointerId: 1, clientY: 300 })
    fireEvent.pointerCancel(handle, { pointerId: 1, clientY: 300 })
    expect(onClose).not.toHaveBeenCalled()
    expect(panel.style.transform).toBe('')
  })

  it('Back after an exit-capable sheet still pops its entry exactly once', async () => {
    const onClose = vi.fn()
    render(
      <BottomSheet isOpen onClose={onClose}>
        <p>x</p>
      </BottomSheet>,
    )
    fake.back()
    await settle()
    expect(onClose).toHaveBeenCalledTimes(1)
    expect(fake.index).toBe(0)
    expect(fake.length).toBe(2)
  })

  it('a tap that drifts 5 px is not captured: the buttons inside keep their click', () => {
    const onInside = vi.fn()
    const { panel, container, onClose } = setup()
    const inside = container.querySelector('button') as HTMLButtonElement
    inside.addEventListener('click', onInside)
    const capture = vi.fn()
    panel.setPointerCapture = capture
    fireEvent.pointerDown(inside, { pointerId: 1, clientX: 50, clientY: 100 })
    now = 40
    fireEvent.pointerMove(inside, { pointerId: 1, clientX: 50, clientY: 105 })
    fireEvent.pointerUp(inside, { pointerId: 1, clientX: 50, clientY: 105 })
    fireEvent.click(inside)
    expect(capture).not.toHaveBeenCalled()
    expect(onInside).toHaveBeenCalledTimes(1)
    expect(onClose).not.toHaveBeenCalled()
    // The panel nudged along with the finger and is back at rest.
    expect(panel.style.transform).toBe('')
  })

  it('captures only past 8 px and clearly vertical, never for a sideways slip', () => {
    const { panel, handle } = setup()
    const capture = vi.fn()
    panel.setPointerCapture = capture
    fireEvent.pointerDown(handle, { pointerId: 1, clientX: 50, clientY: 100 })
    fireEvent.pointerMove(handle, { pointerId: 1, clientX: 80, clientY: 112 })
    expect(capture).not.toHaveBeenCalled()
    fireEvent.pointerMove(handle, { pointerId: 1, clientX: 52, clientY: 112 })
    expect(capture).toHaveBeenCalledTimes(1)
  })
})
