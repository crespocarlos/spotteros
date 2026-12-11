// Small jobs the app does after it is up, in one lazy chunk so none of this costs the entry: sending
// an error report, telling the server the device's time zone, and reading or saving the person's weight
// unit. They never throw, never block anything and send nothing while signed out.
import { loadSession } from './auth'
import { data } from './data'
import { buildReport } from './errorReport'
import { logger } from './logger'
import { setDayZone } from './stats/localDay'
import { readJson, writeJson } from './utils/storage'
import { isWeightUnit, type WeightUnit } from './utils/units'
import { unitKey, zoneKey, zoneRefusedKey } from './utils/userData'

/** At most this many reports per page load, and the same one only once. */
const MAX_PER_LOAD = 5
const sent = new Set<string>()
/** Set when the server says the day's cap is reached: nothing more is sent until the page reloads. */
let capped = false

const buildId = (): string =>
  document.querySelector('meta[name="build"]')?.getAttribute('content') ?? ''

/**
 * Send one error report (`report_error`). Nothing is sent while signed out (checked BEFORE the
 * report counts against the page's five or is remembered as sent, so an error from the sign-in screen is
 * reported if it happens again after sign-in), for noise, for a repeat, after the fifth of this page load, or
 * after the server answered `rate_limited`; any other refusal is dropped.
 */
export const reportClientError = async (scope: string, error: unknown): Promise<void> => {
  try {
    const report = buildReport(scope, error, { hash: location.hash, build: buildId() })
    const skip = (): boolean =>
      capped || !report || sent.size >= MAX_PER_LOAD || sent.has(report.message)
    if (!report || skip()) return
    if (!(await loadSession())) return
    if (skip()) return // another report may have gone out while the session loaded
    sent.add(report.message)
    const res = await data.rpc<{ ok?: boolean; error?: string }>('report_error', {
      payload: report,
    })
    if (res.ok && res.data?.error === 'rate_limited') capped = true
  } catch {
    // A failing reporter must never become the next error. Left out of `logger` on purpose: it would report itself.
  }
}

const isText = (v: unknown): v is string => typeof v === 'string'

/** A zone name this browser can format with; a remembered value that is not one is dropped. */
const usable = (tz: string | null): string | null => {
  if (!tz) return null
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz })
    return tz
  } catch (error) {
    logger.warn('timezone', error)
    return null
  }
}

/**
 * Keep the stored zone equal to the device's: the last zone the server accepted is remembered on this device
 * FOR THIS PERSON (`spotter_timezone:<userId>`), and `set_timezone` is called only when the device's zone differs
 * from it (a new phone, a trip, the first launch, a different person on the same phone). The days of the app
 * follow the zone the server holds: the device's once it is accepted, the remembered one while it cannot be
 * sent (offline), the device's when there is neither. A zone the server refuses is remembered as refused and
 * not sent again until the device's zone changes.
 */
export const syncTimezone = async (): Promise<void> => {
  const session = await loadSession()
  if (!session) return
  const userId = session.user.id
  const device = Intl.DateTimeFormat().resolvedOptions().timeZone
  const known = usable(readJson(zoneKey(userId), isText))
  if (!device) return setDayZone(known)
  if (known === device) return setDayZone(device)
  setDayZone(known)
  if (readJson(zoneRefusedKey(userId), isText) === device) return
  const res = await data.rpc<{ ok?: boolean; error?: string }>('set_timezone', { tz: device })
  if (res.ok && res.data?.ok) {
    writeJson(zoneKey(userId), device)
    setDayZone(device)
  } else if (res.ok && res.data?.error === 'invalid') {
    // The server says no (a name Postgres does not list): remember it, so the next launch does not ask again.
    writeJson(zoneRefusedKey(userId), device)
    logger.warn('timezone', res.data.error)
  } else if (res.ok) {
    logger.warn('timezone', res.data?.error)
  }
}

/**
 * The person's weight unit as the server holds it (`preferences.weight_unit`), remembered on this device for the
 * next first render; null when it cannot be read (offline, no row yet), and the remembered one stays. Also null,
 * remembering nothing, when `stale()` says the answer came too late (the person saved a unit meanwhile).
 */
export const syncWeightUnit = async (
  userId: string,
  stale: () => boolean,
): Promise<WeightUnit | null> => {
  const res = await data.query<{ weight_unit?: unknown }>((c) =>
    c.from('preferences').select('weight_unit').maybeSingle(),
  )
  if (!res.ok) {
    logger.warn('weight-unit', res.error.kind)
    return null
  }
  const unit = res.data?.weight_unit
  if (!isWeightUnit(unit) || stale()) return null
  writeJson(unitKey(userId), unit)
  return unit
}

/** Save the person's weight unit (`set_weight_unit`) and remember it on this device; false when it was not saved. */
export const saveWeightUnit = async (userId: string, unit: WeightUnit): Promise<boolean> => {
  const res = await data.rpc<{ ok?: boolean; error?: string }>('set_weight_unit', { unit })
  if (res.ok && res.data?.ok) {
    writeJson(unitKey(userId), unit)
    return true
  }
  logger.warn('weight-unit', res.ok ? res.data?.error : res.error.kind)
  return false
}
