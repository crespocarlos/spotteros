import type { JSX } from 'preact'
import { usePageEntry } from '../hooks/usePageEntry'
import * as app from '../i18n/en/app'
import { Card } from '../ui/Card'
import { PageHeader } from '../ui/PageHeader'
import { lazyComponent } from '../utils/lazyComponent'

// The notice is long: the page opens at once and the text loads as a chunk of its own.
const PrivacyBody = lazyComponent(
  () => import('./PrivacyBody').then((m) => m.PrivacyBody),
  () => <p class="text-sm text-text-muted">{app.loading}</p>,
)

/** The privacy notice and the medical disclaimer: reachable signed out (`#/privacy`) and from Settings. */
export const PrivacyPage = ({
  onBack,
  backTo,
}: {
  onBack: () => void
  /** Where Back goes, in words (the tab Settings was opened from). */
  backTo?: string
}): JSX.Element => {
  const goBack = usePageEntry(true, onBack)
  return (
    <>
      <PageHeader title={app.privacyTitle} onBack={goBack} {...(backTo ? { backTo } : {})} />
      <Card class="p-4">
        <PrivacyBody />
      </Card>
    </>
  )
}
