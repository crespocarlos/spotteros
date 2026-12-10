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
})
