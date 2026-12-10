import { cleanup, render } from '@testing-library/preact'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { resetEntries } from '../nav'
import { installFakeHistory } from '../testing/fakeHistory'
import { Sheet } from './Sheet'

beforeEach(() => {
  installFakeHistory()
})

afterEach(() => {
  cleanup()
  resetEntries()
  vi.unstubAllGlobals()
})

describe('Sheet', () => {
  it('opens the one dialog with the standard padded panel', () => {
    const { container } = render(
      <Sheet isOpen onClose={() => {}}>
        <p>body</p>
      </Sheet>,
    )
    expect(container.querySelector('dialog')?.open).toBe(true)
    expect(container.querySelector('.sheet-pad')).not.toBeNull()
  })

  it('takes its own panel classes instead of the standard ones', () => {
    const { container } = render(
      <Sheet isOpen panelClass="sheet-pad px-6 max-h-[90dvh] overflow-y-auto" onClose={() => {}}>
        <p>body</p>
      </Sheet>,
    )
    expect(container.querySelector('.max-h-\\[90dvh\\].overflow-y-auto.sheet-pad')).not.toBeNull()
    expect(container.querySelector('.h-\\[90vh\\]')).toBeNull()
  })
})
