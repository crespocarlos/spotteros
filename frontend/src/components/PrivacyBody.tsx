import type { JSX } from 'preact'
import { googleSignInOn } from '../googleSignInOn'
import * as privacy from '../i18n/en/privacy'
import { operator } from '../operator'
import { supportAddress, supportHref } from '../utils/support'

/** The text of the privacy notice (a lazy chunk: the page header loads first). */
export const PrivacyBody = (): JSX.Element => {
  const address = supportAddress()
  return (
    <div class="flex flex-col gap-5">
      <p class="text-caption text-text-muted">{privacy.lastUpdated(privacy.updated)}</p>
      {privacy.sections(operator, googleSignInOn()).map((section) => (
        <section key={section.title} class="flex flex-col gap-2">
          <h2 class="text-base font-semibold text-text-primary">{section.title}</h2>
          {section.body.map((paragraph) => (
            <p key={paragraph} class="text-sm text-text-secondary">
              {paragraph}
            </p>
          ))}
          {section.title === privacy.contactTitle &&
            (address ? (
              <a
                href={supportHref(privacy.supportSubject) ?? undefined}
                class="inline-flex min-h-11 items-center text-sm font-semibold text-accent-hover underline"
              >
                {address}
              </a>
            ) : (
              <p class="text-sm text-text-secondary">{privacy.askInviter}</p>
            ))}
        </section>
      ))}
    </div>
  )
}
