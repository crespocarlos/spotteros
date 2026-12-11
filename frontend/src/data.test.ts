import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createData, mapError, newClientId, rowToProfile, wholeSeconds } from './data.ts'
import type { DataClient } from './supabase.ts'
import { buildLog } from './utils/statsUtils.ts'
import { scheduleCacheKey } from './utils/userData.ts'

const at = <T>(items: readonly T[], index: number): T => {
  const item = items[index]
  assert.ok(item !== undefined, `no item at index ${index}`)
  return item
}

interface Step {
  method: string
  args: unknown[]
}
interface Call {
  kind: 'rpc' | 'from'
  name: string
  args?: unknown
  steps: Step[]
}
type Answer = { data: unknown; error: unknown; status?: number } | Error

/** A stand-in for the supabase-js client: records every request and answers from a queue. */
function stub({
  session = true,
  refreshSession = true,
  answers = [],
}: {
  session?: boolean
  refreshSession?: boolean
  answers?: Answer[]
} = {}) {
  const calls: Call[] = []
  let refreshes = 0
  const queue = [...answers]
  const settle = (call: Call) => {
    calls.push(call)
    const next = queue.shift() ?? { data: null, error: null }
    return next instanceof Error ? Promise.reject(next) : Promise.resolve(next)
  }
  const builder = (call: Call) => {
    const b: Record<string, unknown> = {}
    for (const method of [
      'select',
      'insert',
      'update',
      'order',
      'range',
      'eq',
      'is',
      'limit',
      'maybeSingle',
      'single',
    ]) {
      b[method] = (...args: unknown[]) => {
        call.steps.push({ method, args })
        return b
      }
    }
    // biome-ignore lint/suspicious/noThenProperty: the query builders of supabase-js are thenables, so the stub is too
    b.then = (ok: (v: unknown) => unknown, bad?: (e: unknown) => unknown) =>
      settle(call).then(ok, bad)
    return b
  }
  const client = {
    auth: {
      getSession: async () => ({ data: { session: session ? { access_token: 't' } : null } }),
      refreshSession: async () => {
        refreshes += 1
        return { data: { session: refreshSession ? { access_token: 't2' } : null } }
      },
    },
    rpc: (name: string, args?: unknown) => builder({ kind: 'rpc', name, args, steps: [] }),
    from: (name: string) => builder({ kind: 'from', name, steps: [] }),
  } as unknown as DataClient
  return { client, calls, refreshes: () => refreshes }
}

const memory = () => {
  const m = new Map<string, string>()
  return {
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => void m.set(k, v),
    removeItem: (k: string) => void m.delete(k),
    dump: () => Object.fromEntries(m),
  }
}

const make = (opts: Parameters<typeof stub>[0] = {}, storage = memory()) => {
  const s = stub(opts)
  return { ...s, storage, data: createData(() => s.client, storage) }
}

// ---------- the error mapper ----------

test('mapError: two different sets for one exercise and set number (CS409) is its own kind, not a retry', () => {
  assert.equal(
    mapError(
      { code: 'CS409', message: 'two different sets share one exercise and set number' },
      400,
    ).kind,
    'sets_conflict',
  )
})

test('mapError: the 21st workout of a day says so in words', () => {
  assert.deepEqual(mapError({ code: '23514', message: 'at most 20 sessions a day' }, 400), {
    kind: 'error',
    message: 'You have logged the maximum number of workouts for today',
  })
})

test('mapError: every Supabase and Postgres failure becomes an outcome the app has a screen for', () => {
  const cases: [unknown, number | undefined, string][] = [
    [{ code: 'PGRST301', message: 'JWT expired' }, 401, 'signed_out'],
    [{ code: 'PGRST301', message: 'JWT expired' }, undefined, 'signed_out'],
    [{ code: 'PGRST302', message: 'anonymous access is disabled' }, 401, 'signed_out'],
    [{ code: '42501', message: 'not signed in' }, 403, 'signed_out'],
    [{ code: '42501', message: 'permission denied for table sessions' }, 401, 'signed_out'],
    [{ code: '42501', message: 'permission denied for table sessions' }, 403, 'error'],
    [
      { name: 'AuthSessionMissingError', message: 'Auth session missing!' },
      undefined,
      'signed_out',
    ],
    [{ message: 'Bad Gateway' }, 502, 'auth_unavailable'],
    [{ message: 'upstream' }, 503, 'auth_unavailable'],
    [new TypeError('Failed to fetch'), undefined, 'offline'],
    [{ message: 'TypeError: Failed to fetch' }, undefined, 'offline'],
    [{ message: 'fetch failed' }, undefined, 'offline'],
    [{ message: 'Load failed' }, undefined, 'offline'],
    [{ message: 'x' }, 0, 'offline'],
    [
      { name: 'AuthApiError', message: 'This app is invite-only: enter your invite code first' },
      403,
      'invite_required',
    ],
    [{ code: '23514', message: 'violates check constraint' }, 400, 'error'],
    [null, undefined, 'error'],
  ]
  for (const [err, status, kind] of cases) {
    assert.equal(mapError(err, status).kind, kind, JSON.stringify([err, status]))
  }
})

// ---------- rpc (the lazy account module) ----------

test('rpc calls the named function with its arguments, through the same session handling and error mapper', async () => {
  const ok = make({ answers: [{ data: { ok: true }, error: null }] })
  assert.deepEqual(await ok.data.rpc('accept_terms', { version: 'v' }), {
    ok: true,
    data: { ok: true },
  })
  assert.deepEqual(ok.calls, [
    { kind: 'rpc', name: 'accept_terms', args: { version: 'v' }, steps: [] },
  ])
  const down = make({ answers: [{ data: null, error: { message: 'upstream' }, status: 503 }] })
  const res = await down.data.rpc('export_my_data')
  assert.equal(res.ok, false)
  assert.equal(res.ok ? '' : res.error.kind, 'auth_unavailable')
})

test('publicRpc reaches the function without a session (reserve_invite before sign-up)', async () => {
  const t = make({ session: false, answers: [{ data: { ok: true }, error: null }] })
  assert.deepEqual(await t.data.publicRpc('reserve_invite', { code: 'c', email: 'a@b.co' }), {
    ok: true,
    data: { ok: true },
  })
  assert.deepEqual(
    t.calls.map((c) => [c.kind, c.name]),
    [['rpc', 'reserve_invite']],
  )
})

// ---------- enrollment ----------

test('loadEnrollment calls the enrollment function with no argument and returns the state body', async () => {
  const t = make({ answers: [{ data: { state: 'active', name: 'Pat' }, error: null }] })
  const res = await t.data.loadEnrollment()
  assert.deepEqual(res, { ok: true, data: { state: 'active', name: 'Pat' } })
  assert.deepEqual(t.calls, [{ kind: 'rpc', name: 'enrollment', args: undefined, steps: [] }])
})

test('loadEnrollment maps email_not_verified and account_conflict answers to their screens', async () => {
  for (const kind of ['email_not_verified', 'account_conflict']) {
    const t = make({ answers: [{ data: { error: kind }, error: null }] })
    const res = await t.data.loadEnrollment()
    assert.deepEqual(res, { ok: false, error: { kind } })
  }
})

test('loadEnrollment: a 401, a PGRST301, a 5xx and a network failure map to the screens the app shows', async () => {
  const expectations: [Answer, string][] = [
    [{ data: null, error: { message: 'x' }, status: 401 }, 'signed_out'],
    [{ data: null, error: { code: 'PGRST301', message: 'JWT expired' } }, 'signed_out'],
    [{ data: null, error: { message: 'down' }, status: 503 }, 'auth_unavailable'],
    [new TypeError('Failed to fetch'), 'offline'],
    [{ data: null, error: { message: 'TypeError: Failed to fetch' } }, 'offline'],
  ]
  for (const [answer, kind] of expectations) {
    // Two answers because a signed_out is retried once after a refresh.
    const t = make({ answers: [answer, answer] })
    const res = await t.data.loadEnrollment()
    assert.equal(res.ok === false && res.error.kind, kind)
  }
})

test('loadEnrollment rejects an answer that is not a state body', async () => {
  const t = make({ answers: [{ data: { hello: 1 }, error: null }] })
  const res = await t.data.loadEnrollment()
  assert.equal(res.ok === false && res.error.kind, 'error')
})

// ---------- the session ----------

test('without a session nothing is sent and the outcome is signed_out', async () => {
  const t = make({ session: false })
  for (const res of [
    await t.data.loadEnrollment(),
    await t.data.loadSessions(),
    await t.data.logSession({ workout: 'W', day: 'D', duration_seconds: 5 }),
  ]) {
    assert.equal(res.ok === false && res.error.kind, 'signed_out')
  }
  assert.equal(t.calls.length, 0)
})

test('a rejected token is refreshed once and the request is repeated', async () => {
  const t = make({
    answers: [
      { data: null, error: { code: 'PGRST301', message: 'JWT expired' }, status: 401 },
      { data: { state: 'active' }, error: null },
    ],
  })
  const res = await t.data.loadEnrollment()
  assert.equal(res.ok, true)
  assert.equal(t.refreshes(), 1)
  assert.equal(t.calls.length, 2)
})

test('a token that is still rejected after the refresh signs the person out; no third attempt', async () => {
  const rejected = { data: null, error: { code: 'PGRST301', message: 'JWT expired' }, status: 401 }
  const t = make({ answers: [rejected, rejected, rejected] })
  const res = await t.data.loadEnrollment()
  assert.equal(res.ok === false && res.error.kind, 'signed_out')
  assert.equal(t.refreshes(), 1)
  assert.equal(t.calls.length, 2)
  const noRefresh = make({ refreshSession: false, answers: [rejected, rejected] })
  const res2 = await noRefresh.data.loadEnrollment()
  assert.equal(res2.ok === false && res2.error.kind, 'signed_out')
  assert.equal(noRefresh.calls.length, 1, 'no new session, so no repeat')
})

// ---------- profile ----------

const ROW = {
  experience: 'intermediate',
  goal: 'powerbuilding',
  days_min: 3,
  days_max: 4,
  session_minutes: 60,
  equipment_json: '["dumbbells","barbell","retired_gizmo"]',
  avoid_equipment_json: '["barbell"]',
  injuries_json: '["shoulder","spleen"]',
  injury_note: 'left shoulder',
  avoid_note: '  ',
  favourites_note: null,
  remarks: '',
  onboarding_complete: 1,
}

test('loadProfile reads the person’s one preferences row and builds the profile, dropping unknown keys', async () => {
  const t = make({ answers: [{ data: ROW, error: null }] })
  const res = await t.data.loadProfile()
  assert.deepEqual(
    at(t.calls, 0).steps.map((s) => s.method),
    ['select', 'maybeSingle'],
  )
  assert.equal(at(t.calls, 0).name, 'preferences')
  assert.match(String(at(at(t.calls, 0).steps, 0).args[0]), /equipment_json/)
  assert.deepEqual(res, {
    ok: true,
    data: {
      profile: {
        experience: 'intermediate',
        goal: 'powerbuilding',
        days_min: 3,
        days_max: 4,
        session_minutes: 60,
        equipment: ['dumbbells', 'barbell'],
        avoid_equipment: ['barbell'],
        injuries: ['shoulder'],
        injury_note: 'left shoulder',
        avoid_note: null,
        favourites_note: null,
        remarks: null,
      },
    },
  })
})

test('loadProfile: no row is a null profile, not an error', async () => {
  const t = make({ answers: [{ data: null, error: null }] })
  assert.deepEqual(await t.data.loadProfile(), { ok: true, data: { profile: null } })
})

test('rowToProfile turns NULL columns and malformed JSON into null', () => {
  const empty = rowToProfile({})
  assert.equal(empty.experience, null)
  assert.equal(empty.equipment, null)
  assert.equal(rowToProfile({ equipment_json: 'not json' }).equipment, null)
  assert.equal(rowToProfile({ equipment_json: '{"a":1}' }).equipment, null)
})

test('saveProfile calls save_profile with the mode and the profile, and nothing about who', async () => {
  const profile = { goal: 'strength' }
  for (const mode of ['submit', 'update', 'resubmit'] as const) {
    const t = make({ answers: [{ data: { ok: true }, error: null }] })
    assert.deepEqual(await t.data.saveProfile(mode, profile), { ok: true, data: null })
    assert.deepEqual(at(t.calls, 0), {
      kind: 'rpc',
      name: 'save_profile',
      args: { mode, profile },
      steps: [],
    })
  }
})

test('saveProfile maps the function’s answers', async () => {
  const cases: [unknown, string, unknown?][] = [
    [
      { ok: false, error: 'invalid_profile', fields: { goal: 'must be one of x' } },
      'invalid_profile',
      { goal: 'must be one of x' },
    ],
    [{ ok: false, error: 'not_enrolled' }, 'not_enrolled'],
    [{ ok: false, error: 'removed' }, 'removed'],
    [{ ok: false, error: 'not_found' }, 'not_found'],
    [{ ok: false, error: 'invalid_mode' }, 'error'],
  ]
  for (const [data, kind, fields] of cases) {
    const t = make({ answers: [{ data, error: null }] })
    const res = await t.data.saveProfile('submit', {})
    assert.equal(res.ok === false && res.error.kind, kind)
    if (fields) assert.deepEqual(res.ok === false && res.error.fields, fields)
  }
})

// ---------- schedule ----------

const SCHEDULE = { title: 'Workout 27', from_date: '2026-11-01', to_date: '2026-11-30', days: [] }

test('loadSchedule reads the person’s schedule and keeps it on the device under their own id', async () => {
  const t = make({ answers: [{ data: { content: JSON.stringify(SCHEDULE) }, error: null }] })
  const res = await t.data.loadSchedule('user-1')
  assert.deepEqual(res, { ok: true, data: { schedule: SCHEDULE, fromCache: false } })
  assert.equal(at(t.calls, 0).name, 'schedules')
  assert.deepEqual(Object.keys(t.storage.dump()), [scheduleCacheKey('user-1')])
  assert.deepEqual(t.data.readCachedSchedule('user-1'), SCHEDULE)
})

test('offline, the last schedule saved for this person is served; another person gets nothing', async () => {
  const storage = memory()
  const first = make(
    { answers: [{ data: { content: JSON.stringify(SCHEDULE) }, error: null }] },
    storage,
  )
  await first.data.loadSchedule('user-1')

  const offline = make({ answers: [new TypeError('Failed to fetch')] }, storage)
  assert.deepEqual(await offline.data.loadSchedule('user-1'), {
    ok: true,
    data: { schedule: SCHEDULE, fromCache: true },
  })

  const other = make({ answers: [new TypeError('Failed to fetch')] }, storage)
  const res = await other.data.loadSchedule('user-2')
  assert.equal(
    res.ok === false && res.error.kind,
    'offline',
    'the first person’s schedule is not shown',
  )
  assert.equal(other.data.readCachedSchedule('user-2'), null)
})

test('a server error does not serve the cache (only a missing network does); no schedule is not_found', async () => {
  const storage = memory()
  storage.setItem(scheduleCacheKey('user-1'), JSON.stringify(SCHEDULE))
  const t = make({ answers: [{ data: null, error: { message: 'down' }, status: 503 }] }, storage)
  assert.equal((await t.data.loadSchedule('user-1')).ok === false, true)
  const none = make({ answers: [{ data: null, error: null }] })
  const res = await none.data.loadSchedule('user-1')
  assert.equal(res.ok === false && res.error.kind, 'not_found')
  assert.deepEqual(none.storage.dump(), {})
})

test('a saved schedule that is not the shape the app reads is invalid_schedule, and is neither cached nor served from the cache', async () => {
  for (const content of [
    'not json',
    '[]',
    JSON.stringify({ title: 'x' }),
    JSON.stringify({ ...SCHEDULE, days: [{ title: 'D' }] }),
  ]) {
    const t = make({ answers: [{ data: { content }, error: null }] })
    const res = await t.data.loadSchedule('user-1')
    assert.equal(res.ok === false && res.error.kind, 'invalid_schedule', content)
    assert.deepEqual(t.storage.dump(), {})
  }
  const storage = memory()
  storage.setItem(scheduleCacheKey('user-1'), '{"title": 5}')
  assert.equal(make({}, storage).data.readCachedSchedule('user-1'), null)
})

test('a saved schedule of a newer schema_version is schedule_too_new, is not cached, and removes the older device copy', async () => {
  const content = JSON.stringify({ ...SCHEDULE, schema_version: 99 })
  const t = make({ answers: [{ data: { content }, error: null }] })
  const res = await t.data.loadSchedule('user-1')
  assert.equal(res.ok === false && res.error.kind, 'schedule_too_new')
  assert.deepEqual(t.storage.dump(), {})

  const storage = memory()
  storage.setItem(scheduleCacheKey('user-1'), JSON.stringify(SCHEDULE))
  storage.setItem('other', 'kept')
  const cached = make({ answers: [{ data: { content }, error: null }] }, storage)
  const again = await cached.data.loadSchedule('user-1')
  assert.equal(again.ok === false && again.error.kind, 'schedule_too_new')
  assert.deepEqual(storage.dump(), { other: 'kept' })
  assert.equal(
    cached.data.readCachedSchedule('user-1'),
    null,
    'an offline start finds no older block',
  )
})

test('a legacy-shaped block (no rest, a null field) loads repaired and is cached repaired', async () => {
  const legacy = {
    ...SCHEDULE,
    days: [{ title: 'D', exercises: [{ name: 'Pec Deck', prescription: '3 / 12', cues: null }] }],
  }
  const t = make({ answers: [{ data: { content: JSON.stringify(legacy) }, error: null }] })
  const res = await t.data.loadSchedule('user-1')
  assert.equal(res.ok, true)
  if (res.ok) assert.equal(res.data.schedule.days[0]?.exercises[0]?.rest, '')
})

test('a block saved before the coach wrote ids still loads; so does one with every new field', async () => {
  const old = {
    ...SCHEDULE,
    days: [
      {
        title: 'Push',
        exercises: [{ name: 'Bench', prescription: '4 / 6 to 8', rest: '90s', machine: null }],
      },
    ],
  }
  const current = {
    ...SCHEDULE,
    block_id: 12,
    adaptations: [{ code: 'early_deload', text: 'A lighter week.' }],
    days: [
      {
        title: 'Push',
        estimated_minutes: 55,
        exercises: [
          {
            name: 'Bench',
            prescription: '4 / 6 to 8',
            rest: '90s',
            id: 'bench',
            sets: 4,
            rep_min: 6,
            rep_max: 8,
            rest_s: 90,
            muscle_groups: ['Chest'],
          },
        ],
      },
    ],
  }
  for (const body of [old, current]) {
    const t = make({ answers: [{ data: { content: JSON.stringify(body) }, error: null }] })
    assert.deepEqual(await t.data.loadSchedule('u'), {
      ok: true,
      data: { schedule: body, fromCache: false },
    })
  }
  const wrongType = {
    ...current,
    days: [{ ...current.days[0], exercises: [{ ...current.days[0]?.exercises[0], sets: '4' }] }],
  }
  const t = make({ answers: [{ data: { content: JSON.stringify(wrongType) }, error: null }] })
  const loaded = await t.data.loadSchedule('u')
  assert.equal(loaded.ok, true, 'a malformed optional field is dropped, not fatal')
  if (loaded.ok) assert.equal(loaded.data.schedule.days[0]?.exercises[0]?.sets, undefined)
})

// ---------- swaps on read ----------

const slotted = (id: string, slot: number, options: string[] = []) => ({
  id,
  name: `Name ${id}`,
  prescription: '3 / 8 to 12',
  rest: '90s',
  day_index: 0,
  slot_index: slot,
  swapOptions: options.map((o) => ({
    id: o,
    name: `Name ${o}`,
    prescription: '3 / 8 to 12',
    rest: '90s',
    day_index: 0,
    slot_index: slot,
  })),
})
const BLOCK = {
  ...SCHEDULE,
  block_id: 9,
  days: [{ title: 'Push', exercises: [slotted('bench', 0, ['dip']), slotted('fly', 1)] }],
}
const SWAP = { day_index: 0, slot_index: 0, to_exercise_id: 'dip' }

test('loadSchedule applies the open swaps of the block and caches the merged schedule', async () => {
  const t = make({
    answers: [
      { data: { content: JSON.stringify(BLOCK) }, error: null },
      { data: [SWAP], error: null },
    ],
  })
  const res = await t.data.loadSchedule('user-1')
  assert.ok(res.ok)
  const first = res.data.schedule.days[0]?.exercises[0]
  assert.equal(first?.id, 'dip')
  assert.deepEqual(first?.swappedFrom, { id: 'bench', name: 'Name bench' })
  assert.equal(res.data.swapsFailed, undefined)
  const read = at(t.calls, 1)
  assert.equal(read.name, 'schedule_swaps')
  assert.deepEqual(
    read.steps.map((s) => [s.method, ...s.args]),
    [
      ['select', 'day_index,slot_index,to_exercise_id'],
      ['eq', 'block_id', 9],
      ['is', 'ended_at', null],
      ['order', 'created_at', { ascending: true }],
      ['order', 'id', { ascending: true }],
    ],
  )
  assert.equal(t.data.readCachedSchedule('user-1')?.days[0]?.exercises[0]?.id, 'dip')
})

test('when the swaps cannot be read, the cached merged copy of the same block is served as a device copy', async () => {
  const storage = memory()
  const first = make(
    {
      answers: [
        { data: { content: JSON.stringify(BLOCK) }, error: null },
        { data: [SWAP], error: null },
      ],
    },
    storage,
  )
  await first.data.loadSchedule('user-1')
  const t = make(
    {
      answers: [
        { data: { content: JSON.stringify(BLOCK) }, error: null },
        new TypeError('Failed to fetch'),
      ],
    },
    storage,
  )
  const res = await t.data.loadSchedule('user-1')
  assert.ok(res.ok)
  assert.equal(res.data.schedule.days[0]?.exercises[0]?.id, 'dip')
  assert.equal(res.data.fromCache, true, 'the swaps are as of the last read, not fresh')
  assert.equal(res.data.swapsFailed, undefined)
})

test('a signed-out answer to the swaps read is a failure, not the device copy', async () => {
  const storage = memory()
  storage.setItem(scheduleCacheKey('user-1'), JSON.stringify(BLOCK))
  const t = make(
    {
      refreshSession: false,
      answers: [
        { data: { content: JSON.stringify(BLOCK) }, error: null },
        { data: null, error: { message: 'JWT expired', code: 'PGRST301' }, status: 401 },
      ],
    },
    storage,
  )
  const res = await t.data.loadSchedule('user-1')
  assert.equal(res.ok, false)
  if (!res.ok) assert.equal(res.error.kind, 'signed_out')
})

test('when the swaps cannot be read and no copy of this block is on the device, the saved plan is shown with swapsFailed', async () => {
  const storage = memory()
  storage.setItem(scheduleCacheKey('user-1'), JSON.stringify({ ...BLOCK, block_id: 8 }))
  const t = make(
    {
      answers: [
        { data: { content: JSON.stringify(BLOCK) }, error: null },
        { data: null, error: { message: 'down' }, status: 503 },
      ],
    },
    storage,
  )
  const res = await t.data.loadSchedule('user-1')
  assert.deepEqual(res, {
    ok: true,
    data: { schedule: BLOCK, fromCache: false, swapsFailed: true },
  })
  assert.equal(
    t.data.readCachedSchedule('user-1')?.block_id,
    8,
    'the plan without its swaps is not cached',
  )
})

test('a schedule without a block id (saved before blocks) asks for no swaps', async () => {
  const t = make({ answers: [{ data: { content: JSON.stringify(SCHEDULE) }, error: null }] })
  await t.data.loadSchedule('user-1')
  assert.equal(t.calls.length, 1)
})

// ---------- sessions ----------

const dbRow = (id: number | string, over: Record<string, unknown> = {}) => ({
  id,
  workout: 'W1',
  day: 'D1',
  duration_seconds: '100',
  logged_at: `2026-11-0${Number(id)}T10:00:00.000Z`,
  effort: null,
  user_id: 'u1',
  exercise_end_at: null,
  ...over,
})

test('loadSessions selects the person’s sessions oldest first, parses them and builds the aggregate', async () => {
  const t = make({
    answers: [
      {
        data: [
          dbRow(1, { exercise_end_at: '{"Squat":"2026-11-01T10:05:00Z"}', effort: 4 }),
          dbRow(2, { duration_seconds: 50, effort: 2 }),
          dbRow(3, { day: 'D2', exercise_end_at: 'null' }),
        ],
        error: null,
      },
    ],
  })
  const res = await t.data.loadSessions()
  assert.equal(res.ok, true)
  if (!res.ok) return
  const steps = at(t.calls, 0).steps
  assert.deepEqual(
    steps.map((s) => s.method),
    ['select', 'order', 'order', 'range'],
  )
  assert.deepEqual(at(steps, 1).args, ['logged_at', { ascending: true }])
  assert.deepEqual(at(steps, 3).args, [0, 999])
  assert.deepEqual(at(res.data.sessions, 0).exercise_end_at, { Squat: '2026-11-01T10:05:00Z' })
  assert.equal(at(res.data.sessions, 2).exercise_end_at, null)
  assert.equal(typeof at(res.data.sessions, 0).id, 'number')
  assert.equal(at(res.data.sessions, 0).duration_seconds, 100)
  assert.deepEqual(res.data.log.W1?.D1, {
    count: 2,
    total_seconds: 150,
    last_done: '2026-11-02T10:00:00.000Z',
    avg_effort: 3,
  })
  assert.equal(res.data.log.W1?.D2?.avg_effort, null)
})

test('loadSessions reads a long history in pages', async () => {
  const page = Array.from({ length: 1000 }, (_, i) =>
    dbRow(i + 1, { logged_at: `2026-01-01T00:00:${String(i % 60).padStart(2, '0')}Z` }),
  )
  const t = make({
    answers: [
      { data: page, error: null },
      { data: [dbRow(1001)], error: null },
    ],
  })
  const res = await t.data.loadSessions()
  assert.equal(res.ok && res.data.sessions.length, 1001)
  assert.deepEqual(
    t.calls.map((c) => at(c.steps, 3).args),
    [
      [0, 999],
      [1000, 1999],
    ],
  )
})

test('buildLog matches the aggregate get-log computed: counts, sums, last time, mean of the rated ones', () => {
  const mk = (
    id: number,
    workout: string,
    day: string,
    secs: number,
    at: string,
    effort: number | null,
  ) => ({
    id,
    workout,
    day,
    duration_seconds: secs,
    logged_at: at,
    effort,
    user_id: 'u',
    exercise_end_at: null,
  })
  const log = buildLog([
    mk(1, 'A', 'x', 60, '2026-01-01T00:00:00.000Z', null),
    mk(2, 'A', 'x', 30, '2026-01-03T00:00:00.000Z', 5),
    mk(3, 'A', 'x', 10, '2026-01-02T00:00:00.000Z', 3),
    mk(4, 'B', 'y', 0, '2026-02-01T00:00:00.000Z', null),
  ])
  assert.deepEqual(log.A?.x, {
    count: 3,
    total_seconds: 100,
    last_done: '2026-01-03T00:00:00.000Z',
    avg_effort: 4,
  })
  assert.deepEqual(log.B?.y, {
    count: 1,
    total_seconds: 0,
    last_done: '2026-02-01T00:00:00.000Z',
    avg_effort: null,
  })
})

test('a failed read of sessions is reported, not swallowed', async () => {
  const t = make({ answers: [new TypeError('Failed to fetch')] })
  const res = await t.data.loadSessions()
  assert.equal(res.ok === false && res.error.kind, 'offline')
})

// ---------- logging and rating ----------

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/

test('logSession makes one log_session call with a client id, the session and its sets; no owner, no time', async () => {
  const t = make({ answers: [{ data: { id: '42', created: true }, error: null }] })
  const sets = [{ exercise_key: 'squat', set_index: 1, weight_kg: 100, reps: 5, rpe: 8 }]
  const res = await t.data.logSession({
    workout: 'W1',
    day: 'D1',
    duration_seconds: 12.6,
    exercise_end_at: { Squat: '2026-11-01T10:00:00Z' },
    started_at: '2026-11-01T09:30:00.000Z',
    block_id: 7,
    exercises_done: ['squat'],
    sets,
  })
  assert.ok(res.ok)
  assert.equal(res.data.id, 42)
  assert.equal(res.data.created, true)
  assert.match(res.data.client_id, UUID)
  assert.equal(t.calls.length, 1)
  const call = at(t.calls, 0)
  assert.deepEqual([call.kind, call.name], ['rpc', 'log_session'])
  assert.deepEqual(call.args, {
    payload: {
      client_id: res.data.client_id,
      workout: 'W1',
      day: 'D1',
      duration_seconds: 13,
      exercise_end_at: { Squat: '2026-11-01T10:00:00Z' },
      started_at: '2026-11-01T09:30:00.000Z',
      block_id: 7,
      exercises_done: ['squat'],
      sets,
    },
  })
})

test('logSession without the new fields sends nulls and no sets, as the old callers do', async () => {
  const t = make({ answers: [{ data: { id: 1, created: true }, error: null }] })
  await t.data.logSession({ workout: 'W', day: 'D', duration_seconds: 1 })
  const payload = (at(t.calls, 0).args as { payload: Record<string, unknown> }).payload
  assert.deepEqual(
    [
      payload.exercise_end_at,
      payload.started_at,
      payload.block_id,
      payload.exercises_done,
      payload.sets,
    ],
    [null, null, null, null, []],
  )
})

test('logSession retry: the same client id is sent again and the server answering created=false is a success with the first id', async () => {
  const t = make({
    answers: [new TypeError('Failed to fetch'), { data: { id: 5, created: false }, error: null }],
  })
  const input = { workout: 'W', day: 'D', duration_seconds: 5, client_id: 'c-1' }
  const first = await t.data.logSession(input)
  assert.equal(first.ok === false && first.error.kind, 'offline')
  const second = await t.data.logSession(input)
  assert.deepEqual(second, { ok: true, data: { id: 5, created: false, client_id: 'c-1' } })
  const sent = t.calls.map((c) => (c.args as { payload: { client_id: string } }).payload.client_id)
  assert.deepEqual(sent, ['c-1', 'c-1'])
})

test('logSession without a client id makes a new one for each call', async () => {
  const t = make({
    answers: [
      { data: { id: 1 }, error: null },
      { data: { id: 2 }, error: null },
    ],
  })
  const a = await t.data.logSession({ workout: 'W', day: 'D', duration_seconds: 1 })
  const b = await t.data.logSession({ workout: 'W', day: 'D', duration_seconds: 1 })
  assert.ok(a.ok && b.ok)
  assert.notEqual(a.data.client_id, b.data.client_id)
})

test('newClientId: a v4 id from crypto.randomUUID, from getRandomValues, and with neither', () => {
  assert.match(newClientId(), UUID)
  const g = globalThis as { crypto?: unknown }
  const saved = Object.getOwnPropertyDescriptor(globalThis, 'crypto')
  try {
    for (const fake of [{ getRandomValues: (a: Uint8Array) => a.fill(255) }, undefined]) {
      Object.defineProperty(globalThis, 'crypto', { value: fake, configurable: true })
      assert.match(newClientId(), UUID)
    }
  } finally {
    if (saved) Object.defineProperty(globalThis, 'crypto', saved)
    else delete g.crypto
  }
})

test('logSession needs a workout and a day, and sends nothing without them', async () => {
  const t = make()
  const res = await t.data.logSession({ workout: '', day: 'D', duration_seconds: 5 })
  assert.equal(res.ok === false && res.error.kind, 'error')
  assert.equal(t.calls.length, 0)
})

test('logSession: a failed save leaves the failure to the caller, which keeps the workout on the device', async () => {
  const active = { data: { state: 'active' }, error: null }
  const refused = {
    data: null,
    error: { message: 'new row violates row-level security policy' },
    status: 403,
  }
  const outOfBounds = {
    data: null,
    error: { code: '23514', message: 'violates check constraint "session_sets_reps_check"' },
    status: 400,
  }
  // [answers, expected kind]: a refused insert asks the enrollment function once.
  for (const [answers, kind] of [
    [[new TypeError('Failed to fetch')], 'offline'],
    [[refused, active], 'error'],
    [[refused, { data: { state: 'removed' }, error: null }], 'removed'],
    [[refused, { data: { state: 'unknown' }, error: null }], 'not_enrolled'],
    // a database fault is not a sign-in problem: the caller keeps its screen
    [[{ data: null, error: { message: 'down' }, status: 503 }, active], 'error'],
    // a bad set rolled the session back on the server: an error, the workout stays on the device
    [[outOfBounds, active], 'error'],
    [[{ data: null, error: null }], 'error'],
  ] as [Answer[], string][]) {
    const t = make({ answers })
    const res = await t.data.logSession({ workout: 'W', day: 'D', duration_seconds: 5 })
    assert.equal(res.ok === false && res.error.kind, kind)
  }
})

test('logSession: a token rejected after the refresh signs out and the retry carries the same client id', async () => {
  const stale = { data: null, error: { code: 'PGRST301', message: 'JWT expired' }, status: 401 }
  const t = make({ answers: [stale, { data: { id: 3, created: true }, error: null }] })
  const res = await t.data.logSession({ workout: 'W', day: 'D', duration_seconds: 5 })
  assert.ok(res.ok)
  assert.equal(t.refreshes(), 1)
  const ids = t.calls.map((c) => (c.args as { payload: { client_id: string } }).payload.client_id)
  assert.equal(ids[0], ids[1])
})

test('loadLastSets asks last_sets once for the distinct keys and groups the rows by key', async () => {
  const rows = [
    {
      exercise_key: 'bench',
      session_id: 9,
      logged_at: '2026-11-20T10:00:00.000Z',
      set_index: 2,
      weight_kg: '62.5',
      reps: 8,
      rpe: null,
    },
    {
      exercise_key: 'bench',
      session_id: 9,
      logged_at: '2026-11-20T10:00:00.000Z',
      set_index: 1,
      weight_kg: 60,
      reps: 8,
      rpe: 7.5,
    },
    {
      exercise_key: 'row',
      session_id: 4,
      logged_at: '2026-11-10T10:00:00.000Z',
      set_index: 1,
      weight_kg: 50,
      reps: 10,
      rpe: null,
    },
  ]
  const t = make({ answers: [{ data: rows, error: null }] })
  const res = await t.data.loadLastSets(['bench', 'row', 'bench', '', 'never'])
  assert.deepEqual(at(t.calls, 0).args, { keys: ['bench', 'row', 'never'] })
  assert.deepEqual(at(t.calls, 0).name, 'last_sets')
  assert.ok(res.ok)
  assert.deepEqual(Object.keys(res.data), ['bench', 'row'])
  assert.deepEqual(
    res.data.bench?.sets.map((s) => [s.set_index, s.weight_kg, s.reps, s.rpe]),
    [
      [1, 60, 8, 7.5],
      [2, 62.5, 8, null],
    ],
    'sorted by set, numbers as numbers',
  )
  assert.deepEqual(
    [res.data.bench?.session_id, res.data.bench?.logged_at],
    [9, '2026-11-20T10:00:00.000Z'],
  )
})

test('loadLastSets sends nothing for no keys, caps the keys at 100, and maps failures', async () => {
  const none = make()
  assert.deepEqual(await none.data.loadLastSets([]), { ok: true, data: {} })
  assert.equal(none.calls.length, 0)
  const many = make({ answers: [{ data: [], error: null }] })
  await many.data.loadLastSets(Array.from({ length: 150 }, (_, i) => `k${i}`))
  assert.equal((at(many.calls, 0).args as { keys: string[] }).keys.length, 100)
  const off = make({ answers: [new TypeError('Failed to fetch')] })
  const res = await off.data.loadLastSets(['a'])
  assert.equal(res.ok === false && res.error.kind, 'offline')
  const odd = make({ answers: [{ data: { not: 'rows' }, error: null }] })
  assert.equal((await odd.data.loadLastSets(['a'])).ok, false)
})

test('loadRecentSets reads the newest 30 sets of each distinct key, one request a key, and sends nothing for none', async () => {
  const row = (exercise_key: string, weight_kg: number | string) => ({
    exercise_key,
    session_id: 8,
    set_index: 1,
    weight_kg,
    reps: 8,
  })
  const t = make({
    answers: [
      { data: [row('bench', '62.5')], error: null },
      { data: [row('row', 50)], error: null },
    ],
  })
  const res = await t.data.loadRecentSets(['bench', 'row', 'bench', ''])
  assert.equal(t.calls.length, 2)
  const asked = t.calls.map((call) => {
    assert.equal(call.name, 'session_sets')
    const steps = call.steps.filter((s) => s.method !== 'select')
    assert.deepEqual(steps.slice(1), [
      { method: 'order', args: ['session_id', { ascending: false }] },
      { method: 'limit', args: [30] },
    ])
    return steps[0]
  })
  assert.deepEqual(
    asked.map((s) => s?.args).sort(),
    [
      ['exercise_key', 'bench'],
      ['exercise_key', 'row'],
    ],
    'each request filters on its own key',
  )
  assert.ok(res.ok)
  assert.deepEqual(res.data.map((s) => [s.exercise_key, s.weight_kg]).sort(), [
    ['bench', 62.5],
    ['row', 50],
  ])
  const none = make()
  assert.deepEqual(await none.data.loadRecentSets(['']), { ok: true, data: [] })
  assert.equal(none.calls.length, 0)
  const off = make({ answers: [{ data: [], error: null }, new TypeError('Failed to fetch')] })
  const failed = await off.data.loadRecentSets(['bench', 'row'])
  assert.equal(
    failed.ok === false && failed.error.kind,
    'offline',
    'one failed request fails the read',
  )
})

test('loadSets reads one session’s sets in order, and refuses a bad id without a request', async () => {
  const t = make({
    answers: [
      {
        data: [
          {
            exercise_key: 'a',
            session_id: '3',
            set_index: '1',
            weight_kg: '20.00',
            reps: '5',
            rpe: null,
          },
        ],
        error: null,
      },
    ],
  })
  const res = await t.data.loadSets(3)
  assert.deepEqual(res, {
    ok: true,
    data: [
      {
        exercise_key: 'a',
        session_id: 3,
        set_index: 1,
        weight_kg: 20,
        reps: 5,
        seconds: null,
        rpe: null,
      },
    ],
  })
  const steps = at(t.calls, 0).steps
  assert.equal(at(t.calls, 0).name, 'session_sets')
  assert.deepEqual(steps.find((s) => s.method === 'eq')?.args, ['session_id', 3])
  assert.deepEqual(
    steps.filter((s) => s.method === 'order').map((s) => s.args[0]),
    ['exercise_key', 'set_index'],
  )
  const bad = make()
  const none = await bad.data.loadSets(0)
  assert.equal(none.ok === false && none.error.kind, 'not_found')
  assert.equal(bad.calls.length, 0)
})

test('loadAllSets pages through every set of the person and keeps the order', async () => {
  const row = (id: number, index: number) => ({
    exercise_key: 'a',
    session_id: String(id),
    set_index: String(index),
    weight_kg: '20',
    reps: '5',
    rpe: null,
  })
  const page = Array.from({ length: 1000 }, (_, i) => row(1, i + 1))
  const t = make({
    answers: [
      { data: page, error: null },
      { data: [row(2, 1)], error: null },
    ],
  })
  const res = await t.data.loadAllSets()
  assert.equal(res.ok && res.data.length, 1001)
  assert.equal(res.ok && res.data[1000]?.session_id, 2)
  assert.equal(t.calls.length, 2)
  assert.equal(at(t.calls, 0).name, 'session_sets')
  assert.deepEqual(at(t.calls, 1).steps.find((s) => s.method === 'range')?.args, [1000, 1999])
  const failing = make({ answers: [{ data: null, error: { message: 'down' }, status: 503 }] })
  assert.equal((await failing.data.loadAllSets()).ok, false)
})

test('a 5xx on saveProfile or rateSession is an error, not a sign-in outage', async () => {
  const down = { data: null, error: { message: 'timeout' }, status: 503 }
  const a = make({ answers: [down] })
  const saved = await a.data.saveProfile('update', {})
  assert.equal(saved.ok === false && saved.error.kind, 'error')
  const b = make({ answers: [down] })
  const rated = await b.data.rateSession(1, 3)
  assert.equal(rated.ok === false && rated.error.kind, 'error')
})

test('wholeSeconds: rounds, clamps to 0..2147483647 and turns junk into 0', () => {
  assert.deepEqual(
    [12.6, -5, 1e12, 'soon', null, undefined, NaN].map(wholeSeconds),
    [13, 0, 2147483647, 0, 0, 0, 0],
  )
})

test('rateSession updates only effort, for one id; an update that matches nothing is not_found', async () => {
  const t = make({
    answers: [
      { data: [{ id: 7 }], error: null },
      { data: [], error: null },
    ],
  })
  assert.deepEqual(await t.data.rateSession(7, 4), { ok: true, data: null })
  assert.deepEqual(at(t.calls, 0).steps, [
    { method: 'update', args: [{ effort: 4 }] },
    { method: 'eq', args: ['id', 7] },
    { method: 'select', args: ['id'] },
  ])
  const missed = await t.data.rateSession(7, null)
  assert.equal(missed.ok === false && missed.error.kind, 'not_found')
  assert.deepEqual(at(at(t.calls, 1).steps, 0), { method: 'update', args: [{ effort: null }] })
})

test('rateSession refuses an effort outside 1 to 5 and an id that is not a whole number, without a request', async () => {
  const t = make()
  for (const [id, effort] of [
    [1, 0],
    [1, 6],
    [1, 2.5],
    [1.5, 3],
    [0, 3],
    [-1, 3],
  ] as [number, number][]) {
    const res = await t.data.rateSession(id, effort)
    assert.equal(res.ok, false, JSON.stringify([id, effort]))
  }
  assert.equal(t.calls.length, 0)
})

// ---------- guidance ----------

const GUIDE = {
  status: 'draft',
  summary: 'A press.',
  setup: ['Sit.'],
  steps: ['Press.'],
  mistakes: ['Bounce.'],
  breathing: 'Out on the press.',
  safety: 'Stop if you feel sharp pain.',
  find_it: 'The bench.',
  search_terms: ['bench press'],
  alternatives: [{ id: 'push-up', name: 'Push-up' }],
  videos: [],
}
const guidanceRows = (version: string) => [
  { exercise_id: 'bench', content_version: version, content: JSON.stringify(GUIDE) },
  {
    exercise_id: 'squat',
    content_version: version,
    content: JSON.stringify({ ...GUIDE, summary: 'A squat.' }),
  },
]
const brokenRow = (version: string) => ({
  exercise_id: 'broken',
  content_version: version,
  content: '{not json',
})
const CACHE_KEY = 'spotter_guidance_cache'

test('loadGuidance downloads the rows when nothing is cached, skips a row that is not JSON, and caches it as partial', async () => {
  const t = make({
    answers: [
      { data: [{ content_version: 'v1' }], error: null },
      { data: [...guidanceRows('v1'), brokenRow('v1')], error: null },
    ],
  })
  const res = await t.data.loadGuidance()
  assert.ok(res.ok)
  assert.equal(res.data.version, 'v1')
  assert.equal(res.data.stale, false)
  assert.deepEqual(Object.keys(res.data.items).sort(), ['bench', 'squat'])
  assert.equal(res.data.items.squat?.summary, 'A squat.')
  assert.equal(at(t.calls, 0).name, 'exercise_guidance')
  assert.deepEqual(at(at(t.calls, 0).steps, 1), { method: 'range', args: [0, 0] })
  const cached = JSON.parse(t.storage.dump()[CACHE_KEY] ?? 'null')
  assert.equal(cached.version, 'v1')
  assert.equal(cached.schema, 2)
  assert.equal(cached.partial, true, 'a row that did not parse makes the copy partial')
  assert.deepEqual(Object.keys(cached.items).sort(), ['bench', 'squat'])
})

test('a partial copy is downloaded again at the same version; a complete one is not', async () => {
  const storage = memory()
  await make(
    {
      answers: [
        { data: [{ content_version: 'v1' }], error: null },
        { data: [...guidanceRows('v1'), brokenRow('v1')], error: null },
      ],
    },
    storage,
  ).data.loadGuidance()
  const again = make(
    {
      answers: [
        { data: [{ content_version: 'v1' }], error: null },
        { data: guidanceRows('v1'), error: null },
      ],
    },
    storage,
  )
  const res = await again.data.loadGuidance()
  assert.ok(res.ok)
  assert.equal(again.calls.length, 2, 'asked for the version, then downloaded')
  assert.equal(JSON.parse(storage.dump()[CACHE_KEY] ?? 'null').partial, false)
  const third = make({ answers: [{ data: [{ content_version: 'v1' }], error: null }] }, storage)
  await third.data.loadGuidance()
  assert.equal(third.calls.length, 1)
})

test('the cached version is the one the downloaded rows carry, not the one the first query saw', async () => {
  const t = make({
    answers: [
      { data: [{ content_version: 'v1' }], error: null },
      { data: guidanceRows('v2'), error: null },
    ],
  })
  const res = await t.data.loadGuidance()
  assert.ok(res.ok && res.data.version === 'v2')
  assert.equal(JSON.parse(t.storage.dump()[CACHE_KEY] ?? 'null').version, 'v2')
})

test('calls made while a load is running share it', async () => {
  const t = make({
    answers: [
      { data: [{ content_version: 'v1' }], error: null },
      { data: guidanceRows('v1'), error: null },
    ],
  })
  const [a, b] = await Promise.all([t.data.loadGuidance(), t.data.loadGuidance()])
  assert.ok(a.ok && b.ok)
  assert.equal(t.calls.length, 2, 'one version query and one download for both')
})

test('a copy with another schema is ignored and downloaded again', async () => {
  const storage = memory()
  storage.setItem(CACHE_KEY, JSON.stringify({ schema: 1, version: 'v1', items: { bench: GUIDE } }))
  const t = make(
    {
      answers: [
        { data: [{ content_version: 'v1' }], error: null },
        { data: guidanceRows('v1'), error: null },
      ],
    },
    storage,
  )
  assert.equal(t.data.readCachedGuidance(), null)
  const res = await t.data.loadGuidance()
  assert.ok(res.ok)
  assert.equal(t.calls.length, 2)
})

test('loadGuidance asks only for the version when the cache already has it, and downloads again when it changed', async () => {
  const storage = memory()
  const first = make(
    {
      answers: [
        { data: [{ content_version: 'v1' }], error: null },
        { data: guidanceRows('v1'), error: null },
      ],
    },
    storage,
  )
  await first.data.loadGuidance()
  const same = make({ answers: [{ data: [{ content_version: 'v1' }], error: null }] }, storage)
  const res = await same.data.loadGuidance()
  assert.ok(res.ok && res.data.version === 'v1' && res.data.stale === false)
  assert.equal(same.calls.length, 1, 'one version query, no download')
  assert.deepEqual(Object.keys(res.data.items).sort(), ['bench', 'squat'])

  const changed = make(
    {
      answers: [
        { data: [{ content_version: 'v2' }], error: null },
        { data: [guidanceRows('v2')[0]], error: null },
      ],
    },
    storage,
  )
  const next = await changed.data.loadGuidance()
  assert.ok(next.ok && next.data.version === 'v2')
  assert.deepEqual(Object.keys(next.data.items), ['bench'])
  assert.equal(JSON.parse(storage.dump()[CACHE_KEY] ?? 'null').version, 'v2')
})

test('loadGuidance works offline from the cache, and says it is stale', async () => {
  const storage = memory()
  await make(
    {
      answers: [
        { data: [{ content_version: 'v1' }], error: null },
        { data: guidanceRows('v1'), error: null },
      ],
    },
    storage,
  ).data.loadGuidance()
  for (const failure of [
    new TypeError('Failed to fetch'),
    { data: null, error: { message: 'boom' }, status: 503 },
  ]) {
    const res = await make({ answers: [failure as never] }, storage).data.loadGuidance()
    assert.ok(res.ok, JSON.stringify(failure))
    assert.equal(res.data.stale, true)
    assert.deepEqual(Object.keys(res.data.items).sort(), ['bench', 'squat'])
  }
  // the download itself failing after the version query also falls back to the cache
  const half = await make(
    {
      answers: [
        { data: [{ content_version: 'v9' }], error: null },
        new TypeError('Failed to fetch'),
      ],
    },
    storage,
  ).data.loadGuidance()
  assert.ok(half.ok && half.data.stale && half.data.version === 'v1')
})

test('loadGuidance maps failures: offline with no cache, signed out even with a cache, no session', async () => {
  const offline = await make({ answers: [new TypeError('Failed to fetch')] }).data.loadGuidance()
  assert.equal(offline.ok === false && offline.error.kind, 'offline')

  const storage = memory()
  await make(
    {
      answers: [
        { data: [{ content_version: 'v1' }], error: null },
        { data: guidanceRows('v1'), error: null },
      ],
    },
    storage,
  ).data.loadGuidance()
  const out = await make(
    {
      answers: [{ data: null, error: { code: 'PGRST301', message: 'JWT expired' }, status: 401 }],
      refreshSession: false,
    },
    storage,
  ).data.loadGuidance()
  assert.equal(out.ok === false && out.error.kind, 'signed_out')

  const none = await make({ session: false }).data.loadGuidance()
  assert.equal(none.ok === false && none.error.kind, 'signed_out')
})

test('loadGuidance for a person who sees no rows (removed) keeps the cache and writes nothing', async () => {
  const storage = memory()
  const empty = await make({ answers: [{ data: [], error: null }] }, storage).data.loadGuidance()
  assert.ok(empty.ok)
  assert.deepEqual(empty.data.items, {})
  assert.equal(storage.dump()[CACHE_KEY], undefined)
})

test('readCachedGuidance reads what was stored and ignores a value of the wrong shape', () => {
  const storage = memory()
  const t = make({}, storage)
  assert.equal(t.data.readCachedGuidance(), null)
  storage.setItem(CACHE_KEY, '{not json')
  assert.equal(t.data.readCachedGuidance(), null)
  storage.setItem(CACHE_KEY, JSON.stringify({ schema: 2, version: 3, items: [] }))
  assert.equal(t.data.readCachedGuidance(), null)
  storage.setItem(
    CACHE_KEY,
    JSON.stringify({ schema: 2, version: 'v1', items: { a: GUIDE, b: 'nope' } }),
  )
  const first = t.data.readCachedGuidance()
  assert.deepEqual(Object.keys(first?.items ?? {}), ['a'])
  assert.equal(t.data.readCachedGuidance(), first, 'the same text is parsed once')
})
