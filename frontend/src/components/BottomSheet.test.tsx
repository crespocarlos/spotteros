import { cleanup, fireEvent, render, screen } from '@testing-library/preact'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { resetEntries } from '../nav'
import { type FakeHistory, installFakeHistory, settle } from '../testing/fakeHistory'
import { BottomSheet } from './BottomSheet'

let fake: FakeHistory

beforeEach(() => {
  fake = installFakeHistory()
})

afterEach(() => {
  cleanup()
  resetEntries()
  vi.unstubAllGlobals()
})

const dialog = (container: Element): HTMLDialogElement => {
  const el = container.querySelector('dialog')
  if (!el) throw new Error('no dialog rendered')
  return el
}

describe('BottomSheet', () => {
  it('is closed while isOpen is false and open (modal) once it is true', () => {
    const { container, rerender } = render(
      <BottomSheet isOpen={false} onClose={() => {}}>
        <p>content</p>
      </BottomSheet>,
    )
    expect(dialog(container).open).toBe(false)

    rerender(
      <BottomSheet isOpen={true} onClose={() => {}}>
        <p>content</p>
      </BottomSheet>,
    )
    expect(dialog(container).open).toBe(true)
    expect(screen.getByText('content')).toBeTruthy()

    rerender(
      <BottomSheet isOpen={false} onClose={() => {}}>
        <p>content</p>
      </BottomSheet>,
    )
    expect(dialog(container).open).toBe(false)
  })

  it('gives the focus to the panel when it opens, not to the first control inside', () => {
    const { container } = render(
      <BottomSheet isOpen={true} onClose={() => {}}>
        <button type="button">first</button>
      </BottomSheet>,
    )
    expect(document.activeElement).toBe(container.querySelector('.sheet-panel'))
  })

  it('pushes one history entry when it opens', () => {
    const before = fake.length
    render(
      <BottomSheet isOpen={true} onClose={() => {}}>
        <p>content</p>
      </BottomSheet>,
    )
    expect(fake.length).toBe(before + 1)
    expect(fake.state).toMatchObject({ modal: true })
  })

  it('calls onClose when the backdrop is clicked, not when the panel is', () => {
    const onClose = vi.fn()
    const { container } = render(
      <BottomSheet isOpen={true} onClose={onClose}>
        <button type="button">inside</button>
      </BottomSheet>,
    )
    fireEvent.click(screen.getByText('inside'))
    expect(onClose).not.toHaveBeenCalled()

    const backdrop = container.querySelector('dialog > div')
    if (!backdrop) throw new Error('no backdrop')
    fireEvent.click(backdrop)
    expect(onClose).toHaveBeenCalledTimes(1)
    expect(dialog(container).open).toBe(false)
  })

  it('pops its own entry when the parent closes it, leaving no stale entry', async () => {
    const { rerender } = render(
      <BottomSheet isOpen={true} onClose={() => {}}>
        <p>content</p>
      </BottomSheet>,
    )
    expect(fake.index).toBe(1)
    rerender(
      <BottomSheet isOpen={false} onClose={() => {}}>
        <p>content</p>
      </BottomSheet>,
    )
    await settle()
    expect(fake.index).toBe(0)
  })

  it('calls onClose on Escape', () => {
    const onClose = vi.fn()
    const { container } = render(
      <BottomSheet isOpen={true} onClose={onClose}>
        <p>content</p>
      </BottomSheet>,
    )
    fireEvent.keyDown(dialog(container), { key: 'Escape' })
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('calls onClose on Back only while open, and does not push again', async () => {
    const onClose = vi.fn()
    const { rerender } = render(
      <BottomSheet isOpen={false} onClose={onClose}>
        <p>content</p>
      </BottomSheet>,
    )
    window.dispatchEvent(new PopStateEvent('popstate'))
    expect(onClose).not.toHaveBeenCalled()

    rerender(
      <BottomSheet isOpen={true} onClose={onClose}>
        <p>content</p>
      </BottomSheet>,
    )
    fake.back()
    await settle()
    expect(onClose).toHaveBeenCalledTimes(1)
    expect(fake.index).toBe(0)
  })
})
