import type { JSX } from 'preact'
import { useEffect, useState } from 'preact/hooks'
import { data } from '../data'
import * as app from '../i18n/en/app'
import * as settings from '../i18n/en/settings'
import { logger } from '../logger'
import { type AccountMode, SHEET_TITLE_ID } from '../sheets'
import { Collapsible } from '../ui/Collapsible'
import { ListRow } from '../ui/ListRow'
import { lazyComponent } from '../utils/lazyComponent'

/** The weight unit control and its form pieces are a chunk of their own, loaded when Settings opens. */
const WeightUnit = lazyComponent(
  () => import('./WeightUnitField').then((m) => m.WeightUnitField),
  () => <p class="min-h-11 text-sm text-text-muted">{app.loading}</p>,
)

/** Who is an admin, by email, for this page load: Settings opens often and the answer rarely changes. */
const adminAnswers = new Map<string, boolean>()

export interface SettingsSheetProps {
  name: string
  email: string
  version: string
  onPreferences: () => void
  onPrivacy: () => void
  onAdmin: () => void
  onAccount: (mode: AccountMode) => void
  onExcluded: () => void
  onSignOut: () => void
}

/** The content of the `settings` sheet slot. */
export const SettingsSheet = ({
  name,
  email,
  version,
  onPreferences,
  onPrivacy,
  onAdmin,
  onAccount,
  onExcluded,
  onSignOut,
}: SettingsSheetProps): JSX.Element => {
  const [helpOpen, setHelpOpen] = useState(false)
  // The Admin row is for the people who run the deployment: the database says who they are (one small
  // call, answered once per person per page load); the admin page itself stays a lazy chunk.
  const [isAdmin, setIsAdmin] = useState(adminAnswers.get(email) ?? false)
  useEffect(() => {
    if (adminAnswers.has(email)) return
    let live = true
    Promise.resolve()
      .then(() => data.rpc<boolean>('is_admin'))
      .then((res) => {
        if (!res.ok) return
        adminAnswers.set(email, res.data === true)
        if (live) setIsAdmin(res.data === true)
      })
      .catch((e) => logger.warn('admin-check', e))
    return () => {
      live = false
    }
  }, [email])
  return (
    <>
      <div class="mb-4 flex flex-col items-center gap-0.5 text-center">
        <h2 id={SHEET_TITLE_ID} class="text-base font-semibold text-text-primary">
          {name}
        </h2>
        <p class="text-caption text-text-muted">{email}</p>
      </div>
      <div class="mb-4">
        <WeightUnit />
      </div>
      <div class="flex flex-col gap-2">
        <ListRow label={settings.preferences} icon="sliders" onClick={onPreferences} />
        <ListRow label={settings.excluded} icon="slash" onClick={onExcluded} />
        <ListRow label={app.privacy} icon="lock" onClick={onPrivacy} />
        {isAdmin && <ListRow label={settings.admin} icon="sliders" onClick={onAdmin} />}
        <ListRow label={settings.exportData} icon="plan" onClick={() => onAccount('export')} />
        <ListRow label={settings.importWorkouts} icon="plan" onClick={() => onAccount('import')} />
        <ListRow
          label={settings.help}
          icon="help"
          expanded={helpOpen}
          controls="glossary"
          onClick={() => setHelpOpen((v) => !v)}
        />
        <Collapsible open={helpOpen} id="glossary">
          <dl class="flex flex-col gap-3 px-1 py-2 text-sm">
            {settings.glossary.map(([term, meaning]) => (
              <div key={term}>
                <dt class="font-semibold text-text-primary">{term}</dt>
                <dd class="text-text-secondary">{meaning}</dd>
              </div>
            ))}
          </dl>
        </Collapsible>
        <ListRow label={app.signOut} icon="logout" danger onClick={onSignOut} />
        <ListRow
          label={settings.deleteAccount}
          icon="close"
          danger
          onClick={() => onAccount('delete')}
        />
      </div>
      <p class="mt-4 text-center text-caption text-text-muted">{settings.version(version)}</p>
    </>
  )
}
