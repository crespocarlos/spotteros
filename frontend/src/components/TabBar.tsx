import type { JSX } from 'preact'
import type { Route } from '../hooks/useRoute'
import * as app from '../i18n/en/app'
import { Icon, type IconName } from '../ui/Icon'

type TabRoute = Exclude<Route, 'privacy' | 'admin'>

const TABS: { route: TabRoute; label: string; icon: IconName }[] = [
  { route: 'today', label: app.tabNames.today, icon: 'today' },
  { route: 'plan', label: app.tabNames.plan, icon: 'plan' },
  { route: 'progress', label: app.tabNames.progress, icon: 'stats' },
]

interface TabBarProps {
  route: Route
  onSelect: (route: TabRoute) => void
}

/**
 * The bottom tabs of the signed-in app: 56 px plus the home-indicator inset, 44 px+ targets. The
 * surface is opaque (no blur to composite) and `.tab-bar` has its own view-transition-name, so a
 * View Transition never captures it in the page snapshot or cross-fades it (styles/motion.css).
 */
export const TabBar = ({ route, onSelect }: TabBarProps): JSX.Element => (
  <nav aria-label={app.tabsLabel} class="tab-bar border-t border-border bg-surface">
    <ul class="mx-auto flex h-full max-w-lg">
      {TABS.map((tab) => {
        const current = route === tab.route
        return (
          <li key={tab.route} class="flex-1">
            <button
              type="button"
              aria-current={current ? 'page' : undefined}
              onClick={() => onSelect(tab.route)}
              class={`flex h-full min-h-11 w-full flex-col items-center justify-center gap-0.5 text-caption font-semibold transition-colors duration-(--duration-fast) ease-out ${
                current ? 'text-accent-hover' : 'text-text-muted active:text-text-primary'
              }`}
            >
              <Icon name={tab.icon} size={22} />
              {tab.label}
            </button>
          </li>
        )
      })}
    </ul>
  </nav>
)
