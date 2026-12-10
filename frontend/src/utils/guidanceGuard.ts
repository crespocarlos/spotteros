// The shape of the guidance the database returns, checked before the app draws it or caches it. A
// row that does not have the shape is skipped, so one bad row never hides the others.
import type { Guidance, GuidanceAlternative, GuidanceMap, GuidanceVideo } from '../types.ts'

/** The shape of the cached copy: a cache written with another number is ignored and downloaded again. */
export const GUIDANCE_SCHEMA = 2

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v)
const text = (v: unknown): string => (typeof v === 'string' ? v.trim() : '')
const list = (v: unknown): string[] =>
  Array.isArray(v) ? v.map(text).filter((s) => s.length > 0) : []

const parseVideo = (v: unknown): GuidanceVideo | null => {
  if (!isRecord(v)) return null
  const id = text(v.id)
  if (!/^[A-Za-z0-9_-]{11}$/.test(id)) return null
  const video: GuidanceVideo = {
    id,
    title: text(v.title),
    channel: text(v.channel),
    verified_by: text(v.verified_by),
    verified_at: text(v.verified_at),
  }
  // A video counts as verified only with the metadata the bank requires.
  if (!video.title || !video.channel || !video.verified_by || !video.verified_at) return null
  if (typeof v.start_s === 'number' && Number.isInteger(v.start_s) && v.start_s >= 0) {
    video.start_s = v.start_s
  }
  return video
}

const parseAlternative = (v: unknown): GuidanceAlternative | null => {
  if (!isRecord(v)) return null
  const id = text(v.id)
  const name = text(v.name)
  return /^[a-z0-9]+(-[a-z0-9]+)*$/.test(id) && name ? { id, name } : null
}

/**
 * One guidance object, or null when it is not an object or has neither a summary nor steps (the sheet
 * then shows the cues). Other missing parts become empty and the sheet hides them.
 */
export const parseGuidance = (value: unknown): Guidance | null => {
  if (!isRecord(value)) return null
  const summary = text(value.summary)
  const steps = list(value.steps)
  if (!summary && steps.length === 0) return null
  const reviewedBy = text(value.reviewed_by)
  const reviewedAt = text(value.reviewed_at)
  return {
    status: value.status === 'reviewed' ? 'reviewed' : 'draft',
    ...(value.needs_review === true ? { needs_review: true } : {}),
    ...(reviewedBy ? { reviewed_by: reviewedBy } : {}),
    ...(reviewedAt ? { reviewed_at: reviewedAt } : {}),
    summary,
    setup: list(value.setup),
    steps,
    mistakes: list(value.mistakes),
    breathing: text(value.breathing),
    safety: text(value.safety),
    find_it: text(value.find_it),
    search_terms: list(value.search_terms),
    alternatives: Array.isArray(value.alternatives)
      ? value.alternatives.map(parseAlternative).filter((a): a is GuidanceAlternative => a !== null)
      : [],
    videos: Array.isArray(value.videos)
      ? value.videos.map(parseVideo).filter((v): v is GuidanceVideo => v !== null)
      : [],
  }
}

/** The cached form: `{ schema, version, partial?, items }` with every item checked again. */
export const isGuidanceCache = (
  value: unknown,
): value is {
  schema: number
  version: string
  partial?: boolean
  items: Record<string, unknown>
} =>
  isRecord(value) &&
  value.schema === GUIDANCE_SCHEMA &&
  typeof value.version === 'string' &&
  isRecord(value.items)

/** Keep only the items of a map that parse. */
export const parseGuidanceMap = (items: Record<string, unknown>): GuidanceMap => {
  const out: GuidanceMap = {}
  for (const [id, raw] of Object.entries(items)) {
    const g = parseGuidance(raw)
    if (g) out[id] = g
  }
  return out
}
