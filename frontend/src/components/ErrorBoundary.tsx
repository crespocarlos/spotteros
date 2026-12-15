import { Component, type ComponentChildren } from 'preact'
import { logger } from '../logger'
import { Crash } from '../screens/Crash'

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
    return this.state.failed ? <Crash /> : this.props.children
  }
}
