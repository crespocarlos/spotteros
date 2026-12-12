import type { JSX } from 'preact'
import { usePageEntry } from '../hooks/usePageEntry'
import * as app from '../i18n/en/app'
import { Card } from '../ui/Card'
import { PageHeader } from '../ui/PageHeader'
import { PrivacyBody } from './PrivacyBody'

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
      <PageHeader title={app.privacy} onBack={goBack} {...(backTo ? { backTo } : {})} />
      <Card class="p-4">
        <PrivacyBody />
      </Card>
    </>
  )
}
