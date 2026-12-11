// The lazy chunk behind the logger, the time zone and the weight unit: what it sends, and when it sends nothing.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const loadSession = vi.fn()
const rpc = vi.fn()
vi.mock('./auth', () => ({ loadSession: () => loadSession() }))
vi.mock('./data', () => ({ data: { rpc: (...args: unknown[]) => rpc(...args) } }))

const importFresh = async () => {
  vi.resetModules()
  return import('./clientOps')
}

const KEY = 'spotter_timezone:u'

beforeEach(() => {
  loadSession.mockResolvedValue({ user: { id: 'u' } })
  rpc.mockResolvedValue({ ok: true, data: { ok: true } })
  vi.spyOn(console, 'warn').mockImplementation(() => undefined)
  localStorage.clear()
  location.hash = '#/plan'
  document.head.innerHTML = '<meta name="build" content="deadbeef">'
})
afterEach(() => {
  vi.restoreAllMocks()
  vi.clearAllMocks()
})

describe('reportClientError', () => {
  it('sends the bounded report through report_error with the route and the build', async () => {
    const { reportClientError } = await importFresh()
    await reportClientError('render', new Error('boom'))
    expect(rpc).toHaveBeenCalledTimes(1)
    const [name, args] = rpc.mock.calls[0] as [string, { payload: Record<string, string> }]
    expect(name).toBe('report_error')
    expect(Object.keys(args.payload).sort()).toEqual(['build', 'message', 'route', 'stack'])
    expect(args.payload.route).toBe('#/plan')
    expect(args.payload.build).toBe('deadbeef')
    expect(args.payload.message).toBe('render: Error: boom')
  })

  it('sends nothing while signed out', async () => {
    loadSession.mockResolvedValue(null)
    const { reportClientError } = await importFresh()
    await reportClientError('render', new Error('boom'))
    expect(rpc).not.toHaveBeenCalled()
  })

  it('sends the same error once, at most five per page load, and skips noise', async () => {
    const { reportClientError } = await importFresh()
    await reportClientError('a', new Error('same'))
    await reportClientError('a', new Error('same'))
    await reportClientError('window.error', 'Script error.')
    expect(rpc).toHaveBeenCalledTimes(1)
    for (let i = 0; i < 10; i++) await reportClientError('b', new Error(`different ${i}`))
    expect(rpc).toHaveBeenCalledTimes(5)
  })

  it('checks the session first: a report made while signed out does not use a slot or count as sent, so it goes out after sign-in', async () => {
    loadSession.mockResolvedValue(null)
    const { reportClientError } = await importFresh()
    for (let i = 0; i < 10; i++) await reportClientError('a', new Error(`early ${i}`))
    expect(rpc).not.toHaveBeenCalled()
    loadSession.mockResolvedValue({ user: { id: 'u' } })
    await reportClientError('a', new Error('early 0'))
    for (let i = 1; i < 10; i++) await reportClientError('a', new Error(`early ${i}`))
    expect(rpc).toHaveBeenCalledTimes(5)
  })

  it('stops sending for the session after the server says rate_limited', async () => {
    rpc.mockResolvedValue({ ok: true, data: { ok: false, error: 'rate_limited' } })
    const { reportClientError } = await importFresh()
    await reportClientError('a', new Error('one'))
    await reportClientError('a', new Error('two'))
    expect(rpc).toHaveBeenCalledTimes(1)
  })

  it('skips benign network failures', async () => {
    const { reportClientError } = await importFresh()
    await reportClientError('reject', new TypeError('Load failed'))
    expect(rpc).not.toHaveBeenCalled()
  })

  it('never throws and never blocks: a failing session or request is swallowed', async () => {
    const { reportClientError } = await importFresh()
    loadSession.mockRejectedValueOnce(new Error('no client'))
    await expect(reportClientError('a', new Error('x'))).resolves.toBeUndefined()
    rpc.mockRejectedValueOnce(new Error('offline'))
    await expect(reportClientError('b', new Error('y'))).resolves.toBeUndefined()
  })
})

describe('syncTimezone', () => {
  const device = Intl.DateTimeFormat().resolvedOptions().timeZone

  it('sends the device zone when none is remembered, and remembers what the server accepted', async () => {
    const { syncTimezone } = await importFresh()
    await syncTimezone()
    expect(rpc).toHaveBeenCalledWith('set_timezone', { tz: device })
    expect(JSON.parse(localStorage.getItem(KEY) ?? 'null')).toBe(device)
  })

  it('sends nothing when the remembered zone is the device zone', async () => {
    localStorage.setItem(KEY, JSON.stringify(device))
    const { syncTimezone } = await importFresh()
    await syncTimezone()
    expect(rpc).not.toHaveBeenCalled()
  })

  it('sends the new zone when the device moved, and keeps the old one while the request fails', async () => {
    localStorage.setItem(KEY, JSON.stringify('Pacific/Auckland'))
    rpc.mockResolvedValue({ ok: false, error: { kind: 'offline' } })
    const { syncTimezone } = await importFresh()
    const { localDay } = await import('./stats/localDay')
    await syncTimezone()
    if (device !== 'Pacific/Auckland') {
      expect(rpc).toHaveBeenCalledWith('set_timezone', { tz: device })
      expect(JSON.parse(localStorage.getItem(KEY) ?? 'null')).toBe('Pacific/Auckland')
      // the days follow the stored zone while the new one cannot be sent
      expect(localDay('2026-10-31T23:30:00Z')).toBe('2026-11-01')
    }
  })

  it('ignores a remembered value that is not a zone, and remembers a refusal so the next launch does not ask again', async () => {
    localStorage.setItem(KEY, JSON.stringify('Mars/Olympus'))
    rpc.mockResolvedValue({ ok: true, data: { ok: false, error: 'invalid' } })
    const { syncTimezone } = await importFresh()
    await expect(syncTimezone()).resolves.toBeUndefined()
    expect(rpc).toHaveBeenCalledWith('set_timezone', { tz: device })
    expect(JSON.parse(localStorage.getItem(KEY) ?? 'null')).toBe('Mars/Olympus')
    expect(JSON.parse(localStorage.getItem(`${KEY}:refused`) ?? 'null')).toBe(device)
    rpc.mockClear()
    const again = await importFresh()
    await again.syncTimezone()
    expect(rpc).not.toHaveBeenCalled()
  })

  it('does not remember a failure that is not a refusal (no preferences row yet): it is tried again', async () => {
    rpc.mockResolvedValue({ ok: true, data: { ok: false, error: 'not_found' } })
    const { syncTimezone } = await importFresh()
    await syncTimezone()
    expect(localStorage.getItem(`${KEY}:refused`)).toBeNull()
    expect(localStorage.getItem(KEY)).toBeNull()
  })

  it('remembers the zone per person: a second person signing in on the same device is sent their own', async () => {
    const { syncTimezone } = await importFresh()
    await syncTimezone()
    expect(rpc).toHaveBeenCalledTimes(1)
    loadSession.mockResolvedValue({ user: { id: 'v' } })
    await syncTimezone()
    expect(rpc).toHaveBeenCalledTimes(2)
    expect(JSON.parse(localStorage.getItem('spotter_timezone:v') ?? 'null')).toBe(device)
    await syncTimezone()
    expect(rpc).toHaveBeenCalledTimes(2)
  })

  it('does nothing while signed out', async () => {
    loadSession.mockResolvedValue(null)
    const { syncTimezone } = await importFresh()
    await syncTimezone()
    expect(rpc).not.toHaveBeenCalled()
  })
})

describe('saveWeightUnit', () => {
  it('saves through set_weight_unit and remembers it for the next first render; a refusal or a failure remembers nothing', async () => {
    const { saveWeightUnit } = await importFresh()
    const { rememberedUnit, USER_ID_KEY } = await import('./utils/userData')
    localStorage.setItem(USER_ID_KEY, 'u')
    rpc.mockResolvedValue({ ok: true, data: { ok: true, weight_unit: 'lb' } })
    expect(await saveWeightUnit('u', 'lb')).toBe(true)
    expect(rpc).toHaveBeenCalledWith('set_weight_unit', { unit: 'lb' })
    expect(rememberedUnit(localStorage)).toBe('lb')
    rpc.mockResolvedValue({ ok: true, data: { ok: false, error: 'not_found' } })
    expect(await saveWeightUnit('u', 'kg')).toBe(false)
    rpc.mockResolvedValue({ ok: false, error: { kind: 'offline' } })
    expect(await saveWeightUnit('u', 'kg')).toBe(false)
    expect(rememberedUnit(localStorage)).toBe('lb')
  })
})
