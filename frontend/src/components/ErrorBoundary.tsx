import { Component, type ComponentChildren, type JSX } from 'preact'
import * as app from '../i18n/en/app'
import { logger } from '../logger'
import { Blank } from '../screens/Blank'
import { Button } from '../ui/Button'
import { lazyComponent } from '../utils/lazyComponent'
import { reloadApp } from '../utils/reloadApp'

/**
 * Shown when the Crash chunk itself cannot be loaded (a deploy just replaced it, or there is no network):
 * static text and a reload button, nothing that could fail the same way.
 */
const CrashFallback = (): JSX.Element => (
  <div role="alert" class="app-shell flex min-h-screen items-center justify-center bg-app-bg">
    <div class="flex flex-col items-center gap-4 px-6 text-center">
      <p class="text-base text-text-secondary">{app.crashFallback}</p>
      <Button onClick={reloadApp}>{app.reload}</Button>
    </div>
  </div>
)

// The crash screen is a lazy chunk (the entry holds only this boundary); `Blank` shows while it loads
// and `CrashFallback` shows if the chunk cannot be fetched.
const CrashScreen = lazyComponent(
  () => import('../screens/Crash').then((m) => m.Crash),
  () => <Blank />,
  { Error: CrashFallback },
)

/**
 * Catches what the render of the app throws, reports it once through the logger and shows the reload
 * screen instead of a blank page. Errors in event handlers and promises are not caught by a boundary:
 * the global handlers in main.tsx log those.
 */
export class ErrorBoundary extends Component<{ children: ComponentChildren }, { failed: boolean }> {
  override state = { failed: false }

  override componentDidCatch(error: unknown): void {
    logger.error('render', error)
    this.setState({ failed: true })
  }

  override render(): ComponentChildren {
    return this.state.failed ? <CrashScreen /> : this.props.children
  }
}
