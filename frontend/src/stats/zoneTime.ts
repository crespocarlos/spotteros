// A wall-clock time in a time zone as an instant: "2024-03-10 02:30 in America/New_York" to a UTC timestamp.
// Pure: the zone's offset comes from `Intl.DateTimeFormat`, never from the device's `Date` getters, so the result is
// the same on every device for one stored zone (`stats/localDay`).
import { DAY_MS } from '../../../lib/util/days.ts'

export interface WallTime {
  y: number
  mo: number
  d: number
  h: number
  mi: number
  s: number
}

const formatters = new Map<string, Intl.DateTimeFormat>()

const formatter = (tz: string | undefined): Intl.DateTimeFormat => {
  const key = tz ?? ''
  let f = formatters.get(key)
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', {
      ...(tz ? { timeZone: tz } : {}),
      hourCycle: 'h23',
      year: 'numeric',
      month: 'numeric',
      day: 'numeric',
      hour: 'numeric',
      minute: 'numeric',
      second: 'numeric',
    })
    formatters.set(key, f)
  }
  return f
}

/** The zone's offset from UTC at instant `ms`, in milliseconds (positive east of Greenwich). */
const offsetAt = (ms: number, tz: string | undefined): number => {
  const parts = formatter(tz).formatToParts(new Date(ms))
  const n = (type: string): number => Number(parts.find((p) => p.type === type)?.value ?? 0)
  const asUtc = Date.UTC(n('year'), n('month') - 1, n('day'), n('hour'), n('minute'), n('second'))
  return asUtc - Math.floor(ms / 1000) * 1000
}

/**
 * The instant of wall time `w` in `tz` (an IANA name; undefined is the device's zone). Null when the date does not
 * exist (31 February). A time that a clock change skips (02:30 on a spring-forward night) lands an hour on; a time it
 * repeats (01:30 on a fall-back night) is the first of the two.
 */
export const wallTimeInstant = (w: WallTime, tz: string | undefined): Date | null => {
  const asUtc = Date.UTC(w.y, w.mo - 1, w.d, w.h, w.mi, w.s)
  const pad = (n: number): string => String(n).padStart(2, '0')
  const wanted = `${String(w.y).padStart(4, '0')}-${pad(w.mo)}-${pad(w.d)}`
  if (Number.isNaN(asUtc) || new Date(asUtc).toISOString().slice(0, 10) !== wanted) return null
  if (w.h > 23 || w.mi > 59 || w.s > 59) return null
  // Two candidates, one per offset the zone has around that time: the earliest one that reads back as `w` wins.
  const before = asUtc - offsetAt(asUtc - DAY_MS, tz)
  const after = asUtc - offsetAt(asUtc + DAY_MS, tz)
  const reads = (ms: number): boolean => ms + offsetAt(ms, tz) === asUtc
  const matches = [before, after].filter(reads).sort((a, b) => a - b)
  return new Date(matches[0] ?? Math.max(before, after))
}
