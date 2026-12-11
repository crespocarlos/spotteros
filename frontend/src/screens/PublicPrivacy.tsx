import type { JSX } from 'preact'
import { PrivacyPage } from '../components/PrivacyPage'
import * as app from '../i18n/en/app'

/** The privacy page for someone who is not signed in (the link on the sign-in screen). */
export const PublicPrivacy = ({ onBack }: { onBack: () => void }): JSX.Element => (
  <div class="app-shell min-h-screen bg-app-bg">
    <div class="mx-auto max-w-lg px-5 pt-8">
      <PrivacyPage backTo={app.placeSignIn} onBack={onBack} />
    </div>
  </div>
)
