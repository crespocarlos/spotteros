import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/preact'
import type { ComponentType } from 'preact'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { isChunkLoadError, lazyComponent } from './lazyComponent'

afterEach(cleanup)

const Real = (): preact.JSX.Element => <p>real</p>
const Skeleton = (): preact.JSX.Element => <p>loading</p>

describe('lazyComponent', () => {
  it('shows the fallback, then the component', async () => {
    const Lazy = lazyComponent(async () => Real as ComponentType<object>, Skeleton)
    render(<Lazy />)
    expect(screen.getByText('loading')).toBeTruthy()
    await waitFor(() => expect(screen.getByText('real')).toBeTruthy())
  })

  it('shows the retry when the loader rejects, and retry loads the component', async () => {
    const load = vi
      .fn<() => Promise<ComponentType<object>>>()
      .mockRejectedValueOnce(new Error('network down'))
      .mockResolvedValue(Real as ComponentType<object>)
    const Lazy = lazyComponent(load, Skeleton)
    render(<Lazy />)
    const retry = await screen.findByRole('button', { name: 'Try again' })
    fireEvent.click(retry)
    await waitFor(() => expect(screen.getByText('real')).toBeTruthy())
    expect(load).toHaveBeenCalledTimes(2)
  })

  it('a second mount uses the cached component without loading again', async () => {
    const load = vi.fn(async () => Real as ComponentType<object>)
    const Lazy = lazyComponent(load, Skeleton)
    const first = render(<Lazy />)
    await waitFor(() => expect(screen.getByText('real')).toBeTruthy())
    first.unmount()
    render(<Lazy />)
    await waitFor(() => expect(screen.getByText('real')).toBeTruthy())
    expect(load).toHaveBeenCalledTimes(1)
  })

  it('after preload the first render draws the component at once, with one load', async () => {
    const load = vi.fn(async () => Real as ComponentType<object>)
    const Lazy = lazyComponent(load, Skeleton)
    await Lazy.preload()
    render(<Lazy />)
    expect(screen.getByText('real')).toBeTruthy()
    expect(screen.queryByText('loading')).toBeNull()
    expect(load).toHaveBeenCalledTimes(1)
  })

  it('after a failed retry the button is Reload and calls the injected reload', async () => {
    const load = vi.fn(async () => {
      throw new Error('offline')
    })
    const reload = vi.fn()
    const Lazy = lazyComponent<object>(load, Skeleton, { reload })
    render(<Lazy />)
    fireEvent.click(await screen.findByRole('button', { name: 'Try again' }))
    const button = await screen.findByRole('button', { name: 'Reload' })
    fireEvent.click(button)
    expect(reload).toHaveBeenCalledTimes(1)
    expect(load).toHaveBeenCalledTimes(2)
  })

  it('a chunk-load error offers Reload at once', async () => {
    const load = vi.fn(async () => {
      throw new TypeError('Failed to fetch dynamically imported module: /assets/x.js')
    })
    const reload = vi.fn()
    const Lazy = lazyComponent<object>(load, Skeleton, { reload })
    render(<Lazy />)
    fireEvent.click(await screen.findByRole('button', { name: 'Reload' }))
    expect(reload).toHaveBeenCalledTimes(1)
    expect(load).toHaveBeenCalledTimes(1)
  })

  it('uses a custom error component', async () => {
    const Lazy = lazyComponent<object>(
      async () => {
        throw new Error('x')
      },
      Skeleton,
      { Error: ({ label }) => <p>custom {label}</p> },
    )
    render(<Lazy />)
    expect(await screen.findByText('custom Try again')).toBeTruthy()
  })
})

describe('isChunkLoadError', () => {
  it('recognises the browsers chunk and MIME failures only', () => {
    expect(isChunkLoadError(new Error('Failed to fetch dynamically imported module: x'))).toBe(true)
    expect(isChunkLoadError(new Error('error loading dynamically imported module'))).toBe(true)
    expect(isChunkLoadError(new Error('Importing a module script failed.'))).toBe(true)
    expect(
      isChunkLoadError(new Error('Expected a JavaScript module but the MIME type was text/html')),
    ).toBe(true)
    expect(isChunkLoadError(new Error('boom'))).toBe(false)
  })
})
