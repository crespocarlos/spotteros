import { useEffect, useState } from 'preact/hooks'
import { replaceHash, subscribeRoute } from '../nav'
import { withTransition } from '../utils/motion'

const ROUTES = ['today', 'plan', 'progress', 'privacy', 'admin'] as const
export type Route = (typeof ROUTES)[number]

const DEFAULT_ROUTE: Route = 'today'

export const routeHash = (route: Route): string => `#/${route}`

/** The route a hash names; anything else (empty, unknown, a typo) is Today. */
export const parseRoute = (hash: string): Route => {
  const name = hash.replace(/^#\/?/, '')
  return ROUTES.find((r) => r === name) ?? DEFAULT_ROUTE
}

/**
 * The current route, from the hash of the current history entry. Moving between routes replaces
 * that entry (inside a View Transition where the browser has them), so tabs never add a Back step.
 */
export const useRoute = (): { route: Route; setRoute: (route: Route) => void } => {
  const [route, setRouteState] = useState<Route>(() => parseRoute(location.hash))

  useEffect(() => {
    const sync = (): void => setRouteState(parseRoute(location.hash))
    const unsubscribe = subscribeRoute(sync)
    // A missing or unknown hash becomes the canonical one, in place.
    if (location.hash !== routeHash(parseRoute(location.hash))) {
      replaceHash(routeHash(parseRoute(location.hash)))
    }
    sync()
    return unsubscribe
  }, [])

  const setRoute = (next: Route): void => {
    if (parseRoute(location.hash) === next && location.hash === routeHash(next)) return
    withTransition(() => replaceHash(routeHash(next)))
  }
  return { route, setRoute }
}
