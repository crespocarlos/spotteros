import type { ComponentType, JSX } from 'preact'
import { useEffect, useState } from 'preact/hooks'
import * as app from '../i18n/en/app.ts'
import { reloadApp } from './reloadApp'

type Loader<P> = () => Promise<ComponentType<P>>

/** What an error fallback receives: the component's own props plus the one action it offers. */
type LoadErrorProps<P> = P & {
  /** "Try again" first, "Reload" once a retry failed or the failure is a stale or unreachable chunk. */
  label: string
  onAction: () => void
}

/** The component, plus `preload`: load it now, so its first render draws it at once with no fallback. */
type LazyComponent<P> = ((props: P) => JSX.Element) & { preload: () => Promise<void> }

interface LazyOptions<P> {
  /** Shown when the load fails. Defaults to a generic inline block. */
  Error?: ComponentType<LoadErrorProps<P>>
  /** Replaces `reloadApp()` (tests). */
  reload?: () => void
}

const CHUNK_ERROR =
  /Failed to fetch dynamically imported module|error loading dynamically imported module|Importing a module script failed|MIME type/i

/** True when the error says a code chunk could not be fetched or is stale (a new deploy, a host that answers HTML). */
export const isChunkLoadError = (error: unknown): boolean =>
  CHUNK_ERROR.test(error instanceof Error ? error.message : String(error))

/** The generic inline error: a message and the single action. */
const InlineLoadError = ({ label, onAction }: LoadErrorProps<object>): JSX.Element => (
  <div class="flex min-h-[40vh] flex-col items-center justify-center gap-3 p-6 text-center">
    <p class="text-sm text-text-secondary">{app.partNotLoaded}</p>
    <button
      type="button"
      onClick={onAction}
      class="min-h-11 rounded-control border border-border px-4 py-2 text-sm text-text-primary"
    >
      {label}
    </button>
  </div>
)

/**
 * A component loaded on first render through a dynamic `import()` (its own chunk), with a skeleton
 * while it loads. Unlike `preact/compat`'s `lazy` it needs no compat layer. The loaded component is
 * kept for the next render. A failed load (offline, stale chunk) shows the error fallback with a retry;
 * after a failed retry, or when the error is a chunk-load error, the action becomes a page reload.
 */
export const lazyComponent = <P extends object>(
  load: Loader<P>,
  Fallback: ComponentType<P>,
  options: LazyOptions<P> = {},
): LazyComponent<P> => {
  const ErrorView = (options.Error ?? InlineLoadError) as ComponentType<LoadErrorProps<P>>
  const reload = options.reload ?? reloadApp
  let loaded: ComponentType<P> | null = null
  let pending: Promise<ComponentType<P>> | null = null
  const start = (): Promise<ComponentType<P>> => {
    pending ??= load().then(
      (c) => {
        loaded = c
        return c
      },
      (e) => {
        pending = null
        throw e
      },
    )
    return pending
  }

  const Lazy = (props: P): JSX.Element => {
    const [Loaded, setLoaded] = useState<{ c: ComponentType<P> | null }>({ c: loaded })
    const [failure, setFailure] = useState<{ count: number; chunk: boolean; shown: boolean }>({
      count: 0,
      chunk: false,
      shown: false,
    })
    const [attempt, setAttempt] = useState(0)

    useEffect(() => {
      if (loaded) {
        setLoaded({ c: loaded })
        return
      }
      let cancelled = false
      start().then(
        (c) => {
          if (!cancelled) setLoaded({ c })
        },
        (e: unknown) => {
          if (!cancelled)
            setFailure((f) => ({ count: f.count + 1, chunk: isChunkLoadError(e), shown: true }))
        },
      )
      return () => {
        cancelled = true
      }
    }, [attempt])

    if (Loaded.c) {
      const C = Loaded.c
      return <C {...props} />
    }
    if (failure.shown) {
      const mustReload = failure.count > 1 || failure.chunk
      return (
        <ErrorView
          {...props}
          label={mustReload ? app.reload : app.tryAgain}
          onAction={
            mustReload
              ? reload
              : () => {
                  setFailure((f) => ({ ...f, shown: false }))
                  setAttempt((n) => n + 1)
                }
          }
        />
      )
    }
    return <Fallback {...props} />
  }
  // A failed preload is retried by the first render, which shows the error fallback if it fails again.
  return Object.assign(Lazy, { preload: () => start().then(() => undefined) })
}
