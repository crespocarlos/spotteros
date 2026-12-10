import type { JSX } from 'preact'
import { PRIVACY_SECTIONS, PRIVACY_UPDATED } from '../content/privacy'
import { supportAddress, supportHref } from '../utils/support'

/** The text of the privacy notice (a lazy chunk: the page header loads first). */
export const PrivacyBody = (): JSX.Element => {
  const address = supportAddress()
  return (
    <div class="flex flex-col gap-5">
      <p class="text-caption text-text-muted">Last updated {PRIVACY_UPDATED}</p>
      {PRIVACY_SECTIONS.map((section) => (
        <section key={section.title} class="flex flex-col gap-2">
          <h2 class="text-base font-semibold text-text-primary">{section.title}</h2>
          {section.body.map((paragraph) => (
            <p key={paragraph} class="text-sm text-text-secondary">
              {paragraph}
            </p>
          ))}
          {section.title === 'Contact' &&
            (address ? (
              <a
                href={supportHref('Privacy') ?? undefined}
                class="inline-flex min-h-11 items-center text-sm font-semibold text-accent-hover underline"
              >
                {address}
              </a>
            ) : (
              <p class="text-sm text-text-secondary">Ask the person who invited you.</p>
            ))}
        </section>
      ))}
    </div>
  )
}
