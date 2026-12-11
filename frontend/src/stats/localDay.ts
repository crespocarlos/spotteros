// The calendar day of a stored instant, in the person's time zone. Every day, week and month
// bucket in the app comes from here, never from the UTC prefix of the ISO string: a workout logged
// at 00:30 on 1 December in UTC+1 is a December workout, and one at 20:00 on 31 October in UTC-5 is
// an October one.

const formatters = new Map<string, Intl.DateTimeFormat>()

// The zone every day of the app is read in: the one the server holds for the person (`set_timezone`,
// set by `syncTimezone` once the app is up). Unset: the device's own zone.
let zone: string | undefined

/** Use `tz` for every day from now on; null or empty goes back to the device's zone. The caller passes a valid IANA name. */
export const setDayZone = (tz: string | null | undefined): void => {
  zone = tz || undefined
}

/** The zone set by `setDayZone`; undefined means the device's own. */
export const dayZone = (): string | undefined => zone

const formatter = (tz: string | undefined): Intl.DateTimeFormat => {
  const key = tz ?? ''
  let f = formatters.get(key)
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', {
      ...(tz ? { timeZone: tz } : {}),
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    })
    formatters.set(key, f)
  }
  return f
}

/**
 * `YYYY-MM-DD` of `iso` in `tz` (an IANA name; the zone set by `setDayZone`, else the device's); '' for a timestamp
 * that is not a date, so a bad row is skipped by its caller instead of throwing.
 */
export const localDay = (iso: string, tz: string | undefined = zone): string => {
  const at = new Date(iso)
  if (Number.isNaN(at.getTime())) return ''
  const parts = formatter(tz).formatToParts(at)
  const get = (type: string): string => parts.find((p) => p.type === type)?.value ?? ''
  return `${get('year')}-${get('month')}-${get('day')}`
}

/** `YYYY-MM` of `iso` in `tz`. */
const localMonth = (iso: string, tz?: string): string => localDay(iso, tz).slice(0, 7)

/** Items grouped by their local month, keyed `YYYY-MM`, in the order the items came. */
export const bucketByMonth = <T extends { logged_at: string }>(
  items: readonly T[],
  tz?: string,
): Map<string, T[]> => {
  const out = new Map<string, T[]>()
  for (const item of items) {
    const key = localMonth(item.logged_at, tz)
    if (key === '') continue
    const bucket = out.get(key)
    if (bucket) bucket.push(item)
    else out.set(key, [item])
  }
  return out
}
