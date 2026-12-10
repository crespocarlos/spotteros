import type { JSX } from 'preact'

/** What is shown while nothing can be: a neutral loading state, not the shape of any one screen. */
export const Blank = (): JSX.Element => (
  <div
    role="status"
    aria-busy="true"
    class="app-shell flex min-h-screen items-center justify-center bg-app-bg"
  >
    <img src="/icon-192x192.png" alt="" class="h-16 w-16 animate-pulse rounded-card" />
    <span class="sr-only">Loading…</span>
  </div>
)
