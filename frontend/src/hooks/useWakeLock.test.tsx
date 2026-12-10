import { act, cleanup, render } from '@testing-library/preact'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useWakeLock } from './useWakeLock'

const Harness = ({ active }: { active: boolean }) => {
  useWakeLock(active)
  return null
}

interface Sentinel {
  released: boolean
  release: () => Promise<void>
}

let request: ReturnType<typeof vi.fn>
let sentinels: Sentinel[]
let visibility: DocumentVisibilityState

const setVisibility = async (next: DocumentVisibilityState): Promise<void> => {
  visibility = next
  if (next === 'hidden') for (const s of sentinels) s.released = true // the browser drops it
  await act(async () => {
    document.dispatchEvent(new Event('visibilitychange'))
    await Promise.resolve()
  })
}

beforeEach(() => {
  sentinels = []
  visibility = 'visible'
  request = vi.fn(async () => {
    const s: Sentinel = {
      released: false,
      release: async () => {
        s.released = true
      },
    }
    sentinels.push(s)
    return s
  })
  vi.stubGlobal('navigator', { wakeLock: { request } })
  Object.defineProperty(document, 'visibilityState', { get: () => visibility, configurable: true })
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe('useWakeLock', () => {
  it('requests the lock while a workout is active and again when the page becomes visible', async () => {
    render(<Harness active={true} />)
    await act(async () => {
      await Promise.resolve()
    })
    expect(request).toHaveBeenCalledTimes(1)

    await setVisibility('hidden')
    expect(request).toHaveBeenCalledTimes(1)
    await setVisibility('visible')
    expect(request).toHaveBeenCalledTimes(2)
  })

  it('does not request a second lock while one is held', async () => {
    render(<Harness active={true} />)
    await act(async () => {
      await Promise.resolve()
    })
    await setVisibility('visible')
    expect(request).toHaveBeenCalledTimes(1)
  })

  it('requests nothing when no workout is active, and releases when it ends', async () => {
    const { rerender } = render(<Harness active={false} />)
    await setVisibility('visible')
    expect(request).not.toHaveBeenCalled()

    rerender(<Harness active={true} />)
    await act(async () => {
      await Promise.resolve()
    })
    expect(sentinels[0]?.released).toBe(false)
    rerender(<Harness active={false} />)
    expect(sentinels[0]?.released).toBe(true)
    await setVisibility('visible')
    expect(request).toHaveBeenCalledTimes(1)
  })

  it('keeps one request in flight: two quick visibility events leak no sentinel', async () => {
    let finish: (s: Sentinel) => void = () => {}
    request.mockImplementationOnce(
      () =>
        new Promise<Sentinel>((resolve) => {
          finish = resolve
        }),
    )
    render(<Harness active={true} />)
    await setVisibility('visible')
    await setVisibility('visible')
    expect(request).toHaveBeenCalledTimes(1)
    const sentinel: Sentinel = { released: false, release: async () => {} }
    await act(async () => {
      finish(sentinel)
      await Promise.resolve()
    })
    expect(request).toHaveBeenCalledTimes(1)
    await setVisibility('visible')
    expect(request).toHaveBeenCalledTimes(1)
  })

  it('releases a sentinel that arrives after the workout ended', async () => {
    let finish: (s: Sentinel) => void = () => {}
    request.mockImplementationOnce(
      () =>
        new Promise<Sentinel>((resolve) => {
          finish = resolve
        }),
    )
    const { rerender } = render(<Harness active={true} />)
    rerender(<Harness active={false} />)
    const sentinel: Sentinel = { released: false, release: vi.fn(async () => {}) }
    await act(async () => {
      finish(sentinel)
      await Promise.resolve()
    })
    expect(sentinel.release).toHaveBeenCalled()
  })
})
