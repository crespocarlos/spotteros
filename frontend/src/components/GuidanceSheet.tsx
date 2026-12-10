import type { ComponentChildren, JSX } from 'preact'
import { useState } from 'preact/hooks'
import { type GuidanceState, useGuidance } from '../hooks/useGuidance'
import { openSheet, SHEET_TITLE_ID } from '../sheets'
import type { Exercise, Guidance, GuidanceMap, GuidanceVideo } from '../types'
import { Button } from '../ui/Button'
import { Icon } from '../ui/Icon'
import { isDraft, musclesOf } from '../utils/guidanceView'
import { embedUrl, searchQuery, searchUrl, watchUrl, youtubeUrl } from '../utils/youtube'

interface GuidanceSheetProps {
  exercise: Exercise
  /** "Feedback": the exercise's Feedback sheet takes this one's place (one sheet, one history entry). */
  onOptions?: (() => void) | undefined
  onClose: () => void
}

const LINK =
  'inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-control border border-border px-4 text-sm font-semibold text-text-secondary transition-colors duration-(--duration-fast) ease-out hover:bg-surface-2 focus-visible:ring-2 focus-visible:ring-accent-hover active:bg-surface-2'

/** A heading and its content; a section with no content is not drawn at all. */
const Section = ({
  title,
  children,
}: {
  title: string
  children: ComponentChildren
}): JSX.Element => (
  <section class="mt-4">
    <h3 class="mb-1.5 text-caption font-semibold uppercase tracking-wider text-text-secondary">
      {title}
    </h3>
    {children}
  </section>
)

const Steps = ({ items }: { items: string[] }): JSX.Element => (
  <ol class="list-decimal space-y-1.5 pl-5 text-sm text-text-primary">
    {items.map((item) => (
      <li key={item}>{item}</li>
    ))}
  </ol>
)

const Bullets = ({ items }: { items: string[] }): JSX.Element => (
  <ul class="list-disc space-y-1.5 pl-5 text-sm text-text-primary">
    {items.map((item) => (
      <li key={item}>{item}</li>
    ))}
  </ul>
)

const Text = ({ children }: { children: ComponentChildren }): JSX.Element => (
  <p class="text-sm leading-relaxed text-text-primary">{children}</p>
)

/** A verified video: nothing loads from YouTube until it is tapped, and the privacy note says so before. */
const VideoPlayer = ({
  video,
  name,
}: {
  video: GuidanceVideo
  name: string
}): JSX.Element | null => {
  const [playing, setPlaying] = useState(false)
  const src = embedUrl(video.id, video.start_s)
  const page = watchUrl(video.id, video.start_s)
  if (!src || !page) return null
  return (
    <div class="rounded-control bg-surface-2 p-3">
      <p class="text-sm font-semibold text-text-primary">{video.title}</p>
      <p class="mb-2 text-caption text-text-secondary">{video.channel}</p>
      {playing ? (
        <div class="aspect-video w-full overflow-hidden rounded-control bg-app-bg">
          <iframe
            class="h-full w-full"
            src={src}
            title={`${name}: ${video.title}`}
            allow="encrypted-media; picture-in-picture; fullscreen"
            allowFullScreen
            referrerPolicy="strict-origin-when-cross-origin"
            sandbox="allow-scripts allow-same-origin allow-presentation allow-popups allow-popups-to-escape-sandbox"
          />
        </div>
      ) : (
        <>
          <p class="mb-2 text-caption text-text-secondary">
            Playing loads YouTube, which may set cookies and see your IP address.
          </p>
          <Button full onClick={() => setPlaying(true)}>
            <Icon name="play" size={16} />
            Play video
          </Button>
        </>
      )}
      <a class={`${LINK} mt-2`} href={page} target="_blank" rel="noopener noreferrer">
        Open on YouTube
      </a>
    </div>
  )
}

/** Videos a person verified, else an honest search: a link to YouTube's results, said to be a search. */
const Videos = ({
  exercise,
  videos,
}: {
  exercise: Exercise
  videos: GuidanceVideo[]
}): JSX.Element => {
  if (videos.length > 0) {
    return (
      <Section title="Video">
        <div class="flex flex-col gap-2">
          {videos.slice(0, 3).map((v) => (
            <VideoPlayer key={v.id} video={v} name={exercise.name} />
          ))}
        </div>
      </Section>
    )
  }
  const own = youtubeUrl(exercise.youtube_url)
  const query = searchQuery(exercise.name, exercise.machine)
  return (
    <Section title="Video">
      {own ? (
        <a class={LINK} href={own} target="_blank" rel="noopener noreferrer">
          <Icon name="play" size={16} />
          Open on YouTube (not checked)
        </a>
      ) : (
        <>
          <a class={LINK} href={searchUrl(query)} target="_blank" rel="noopener noreferrer">
            <Icon name="play" size={16} />
            Search YouTube
          </a>
          <p class="mt-1.5 text-caption text-text-secondary">
            This is a search for “{query}”, not a checked video.
          </p>
        </>
      )}
    </Section>
  )
}

/** What the sheet shows when the exercise has no guidance: its cues and equipment, as before. */
const Fallback = ({ exercise }: { exercise: Exercise }): JSX.Element => (
  <>
    {exercise.machine && (
      <Section title="Equipment">
        <Text>{exercise.machine}</Text>
      </Section>
    )}
    {exercise.cues && (
      <Section title="Cues">
        <p class="whitespace-pre-line text-sm leading-relaxed text-text-primary">{exercise.cues}</p>
      </Section>
    )}
  </>
)

const Muscles = ({ exercise }: { exercise: Exercise }): JSX.Element | null => {
  const { primary, secondary } = musclesOf(exercise)
  if (primary.length === 0 && secondary.length === 0) return null
  return (
    <Section title="Muscles worked">
      <Text>
        {primary.length > 0 && <span class="font-semibold">{primary.join(', ')}</span>}
        {primary.length > 0 && secondary.length > 0 && ', then '}
        {secondary.length > 0 && secondary.join(', ')}
      </Text>
    </Section>
  )
}

/** Other exercises for the same muscles; one the device has guidance for opens its own "How to". */
const Alternatives = ({
  items,
  all,
}: {
  items: Guidance['alternatives']
  all: GuidanceMap
}): JSX.Element => (
  <Section title="Alternatives">
    <p class="mb-1.5 text-caption text-text-secondary">
      These train similar muscles in a different way.
    </p>
    <ul class="space-y-1">
      {items.map((alt) => (
        <li key={alt.id}>
          {all[alt.id] ? (
            <button
              type="button"
              class="min-h-11 w-full rounded-control px-1 text-left text-sm font-semibold text-accent-hover underline underline-offset-2 focus-visible:ring-2 focus-visible:ring-accent-hover active:bg-surface-2"
              onClick={() =>
                openSheet('guidance', {
                  exercise: { id: alt.id, name: alt.name, prescription: '', rest: '' },
                })
              }
            >
              {alt.name}
            </button>
          ) : (
            <span class="text-sm text-text-primary">{alt.name}</span>
          )}
        </li>
      ))}
    </ul>
  </Section>
)

const Full = ({
  exercise,
  g,
  all,
}: {
  exercise: Exercise
  g: Guidance
  all: GuidanceMap
}): JSX.Element => (
  <>
    {g.summary && <p class="mt-2 text-sm leading-relaxed text-text-primary">{g.summary}</p>}
    <Muscles exercise={exercise} />
    {(g.find_it || exercise.machine) && (
      <Section title="Where to find it">
        {g.find_it && (
          <Text>
            {g.find_it}
            {g.needs_review && (
              <>
                {' '}
                <span class="whitespace-nowrap rounded-pill border border-warning/50 bg-warning/20 px-2 py-0.5 text-caption text-warning-soft">
                  Check this against your gym
                </span>
              </>
            )}
          </Text>
        )}
        {exercise.machine && (
          <p class="mt-1 text-caption text-text-secondary">Equipment: {exercise.machine}</p>
        )}
      </Section>
    )}
    {g.setup.length > 0 && (
      <Section title="Set up">
        <Steps items={g.setup} />
      </Section>
    )}
    {g.steps.length > 0 && (
      <Section title="Steps">
        <Steps items={g.steps} />
      </Section>
    )}
    {g.mistakes.length > 0 && (
      <Section title="Common mistakes">
        <Bullets items={g.mistakes} />
      </Section>
    )}
    {g.breathing && (
      <Section title="Breathing">
        <Text>{g.breathing}</Text>
      </Section>
    )}
    {g.safety && (
      <Section title="Safety">
        <Text>{g.safety}</Text>
      </Section>
    )}
    {g.alternatives.length > 0 && <Alternatives items={g.alternatives} all={all} />}
  </>
)

/** One line about why the full text is missing, above the cues that stand in for it. */
const UNAVAILABLE: Record<NonNullable<GuidanceState['unavailable']>, string> = {
  offline: 'The full how-to needs a connection the first time. Showing the cues for now.',
  missing: 'The full how-to is not available yet for this exercise. Showing its cues.',
}

/** Content of the `guidance` slot (the host owns the dialog, its scroll and its history entry). */
export const GuidanceSheet = ({
  exercise,
  onOptions,
  onClose,
}: GuidanceSheetProps): JSX.Element => {
  const { guidance, all, loading, unavailable } = useGuidance(exercise)
  return (
    <>
      <h2 id={SHEET_TITLE_ID} class="text-lg font-semibold text-text-primary">
        {exercise.name}
      </h2>
      {isDraft(guidance) && (
        <p class="mt-1 text-caption text-text-secondary">
          Written by the app, not yet checked by a coach. Stop and ask someone in the gym if you are
          unsure.
        </p>
      )}
      {guidance ? (
        <Full exercise={exercise} g={guidance} all={all} />
      ) : loading ? (
        <div role="status" class="mt-3">
          <p class="text-sm text-text-secondary">Loading how to…</p>
          <div class="mt-2 h-24 animate-pulse rounded-control bg-surface-2" />
        </div>
      ) : (
        <>
          {unavailable && (
            <p class="mt-3 text-caption text-text-secondary">{UNAVAILABLE[unavailable]}</p>
          )}
          <Muscles exercise={exercise} />
          <Fallback exercise={exercise} />
        </>
      )}
      <Videos exercise={exercise} videos={guidance?.videos ?? []} />
      <div class={`mt-6 grid gap-2 ${onOptions ? 'grid-cols-2' : ''}`}>
        {onOptions && (
          <Button full variant="secondary" onClick={onOptions}>
            Feedback
          </Button>
        )}
        <Button full variant="secondary" onClick={onClose}>
          Close
        </Button>
      </div>
    </>
  )
}
