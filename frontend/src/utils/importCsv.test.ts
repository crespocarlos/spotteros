// The Strong and Hevy CSV reader: formats by header, units, logging kinds, what is left out, and the client ids
// that make a second import of the same file write nothing.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import ids from '../generated/exercise-ids.json' with { type: 'json' }
import { importBatches } from '../importApi.ts'
import { type ImportOptions, type ImportSession, importClientId, parseImport } from './importCsv.ts'

const NOW = new Date('2026-12-01T00:00:00Z')
const opts = (extra: Partial<ImportOptions> = {}): ImportOptions => ({
  unit: 'kg',
  ids,
  now: NOW,
  tz: 'UTC',
  ...extra,
})

const STRONG = [
  'Date,Workout Name,Duration,Exercise Name,Set Order,Weight,Reps,Distance,Seconds,Notes,Workout Notes,RPE',
  '2024-03-01 08:00:00,"Pull, heavy",1h 5m,Pull Up,W,0,5,0,0,,,',
  '2024-03-01 08:00:00,"Pull, heavy",1h 5m,Pull Up,1,0,8,0,0,"slow, controlled",,8',
  '2024-03-01 08:00:00,"Pull, heavy",1h 5m,Pull Up,2,,7,0,0,,,',
  '2024-03-01 08:00:00,"Pull, heavy",1h 5m,Romanian Deadlift (Barbell),1,100,8,0,0,,,',
  '2024-03-01 08:00:00,"Pull, heavy",1h 5m,Plank,1,0,0,0,60,,,',
  '2024-03-01 08:00:00,"Pull, heavy",1h 5m,Bench Press (Barbell),1,60,8,0,0,,,',
  '2024-02-27 18:30:00,Legs,45m,Running,1,0,0,5,1800,"line one',
  'line two",,',
].join('\r\n')

const HEVY = [
  'title,start_time,end_time,description,exercise_title,superset_id,exercise_notes,set_index,set_type,weight_lbs,reps,distance_miles,duration_seconds,rpe',
  'Upper,"5 Mar 2024, 07:00","5 Mar 2024, 07:50",,Romanian Deadlift (Barbell),,,0,warmup,95,10,,,',
  'Upper,"5 Mar 2024, 07:00","5 Mar 2024, 07:50",,Romanian Deadlift (Barbell),,,1,normal,225,5,,,9',
  'Upper,"5 Mar 2024, 07:00","5 Mar 2024, 07:50",,Push Up,,,2,failure,,20,,,',
  'Upper,"5 Mar 2024, 07:00","5 Mar 2024, 07:50",,Plank,,,3,normal,,,,45,',
].join('\n')

test('the Strong sample: one workout, its kinds and set numbers, and what is left out', () => {
  const r = parseImport(STRONG, opts())
  assert.ok(r.ok)
  const { preview } = r
  assert.equal(preview.source, 'strong')
  assert.equal(preview.unitInFile, null)
  assert.equal(preview.sessions.length, 1, 'the running workout has no set to import')
  const [s] = preview.sessions
  assert.equal(s?.day, 'Pull, heavy')
  assert.equal(s?.started_at, '2024-03-01T08:00:00.000Z')
  assert.equal(s?.logged_at, '2024-03-01T09:05:00.000Z')
  assert.equal(s?.duration_seconds, 3900)
  assert.deepEqual(s?.exercises_done, ['pull-up', 'barbell-romanian-deadlift', 'plank'])
  assert.deepEqual(s?.sets, [
    { exercise_key: 'pull-up', set_index: 1, weight_kg: 0, reps: 8, seconds: null, rpe: 8 },
    { exercise_key: 'pull-up', set_index: 2, weight_kg: 0, reps: 7, seconds: null, rpe: null },
    {
      exercise_key: 'barbell-romanian-deadlift',
      set_index: 1,
      weight_kg: 100,
      reps: 8,
      seconds: null,
      rpe: null,
    },
    { exercise_key: 'plank', set_index: 1, weight_kg: 0, reps: null, seconds: 60, rpe: null },
  ])
  assert.equal(preview.setCount, 4)
  assert.deepEqual(preview.unmatched, [
    { name: 'Bench Press (Barbell)', sets: 1 },
    { name: 'Running', sets: 1 },
  ])
  assert.equal(preview.warmups, 1)
})

test('the Hevy sample: the unit comes from the header, pounds are stored as kilograms, warm-ups are left out', () => {
  const r = parseImport(HEVY, opts({ unit: 'kg' }))
  assert.ok(r.ok)
  const { preview } = r
  assert.equal(preview.source, 'hevy')
  assert.equal(preview.unitInFile, 'lb')
  assert.equal(preview.warmups, 1)
  const [s] = preview.sessions
  assert.equal(s?.duration_seconds, 3000, 'end_time minus start_time')
  assert.deepEqual(
    s?.sets.map((x) => [x.exercise_key, x.weight_kg, x.reps, x.seconds, x.rpe]),
    [
      ['barbell-romanian-deadlift', 102.06, 5, null, 9],
      ['push-up', 0, 20, null, null],
      ['plank', 0, null, 45, null],
    ],
  )
})

test('a file that does not say its unit is read in the unit chosen: Strong in pounds', () => {
  const r = parseImport(STRONG, opts({ unit: 'lb' }))
  assert.ok(r.ok)
  assert.equal(r.preview.sessions[0]?.sets[2]?.weight_kg, 45.36)
})

test("the file's local times are read in the person's stored zone, whatever the device's", () => {
  const r = parseImport(STRONG, opts({ tz: 'America/New_York' }))
  assert.ok(r.ok)
  assert.equal(r.preview.sessions[0]?.started_at, '2024-03-01T13:00:00.000Z')
  assert.equal(r.preview.sessions[0]?.logged_at, '2024-03-01T14:05:00.000Z')
})

test('table: header detection, quoting, refusals', () => {
  const strongHead =
    'Date,Workout Name,Duration,Exercise Name,Set Order,Weight,Reps,Distance,Seconds,Notes,Workout Notes,RPE'
  const cases: { name: string; csv: string; expect: string | number }[] = [
    {
      name: 'an unknown header',
      csv: 'date,exercise,kg,reps\n2024-01-01,Squat,100,5',
      expect: 'error',
    },
    { name: 'an empty file', csv: '', expect: 'error' },
    { name: 'a header and nothing else', csv: strongHead, expect: 'error' },
    {
      name: 'a semicolon file with decimal commas',
      csv: `${strongHead.replace(/,/g, ';')}\n2024-01-01 10:00:00;A;30m;Pull Up;1;2,5;6;;;;;`,
      expect: 2.5,
    },
    {
      name: 'a byte order mark and a quoted quote',
      csv: `﻿${strongHead}\n2024-01-01 10:00:00,"The ""A"" day",30m,Pull Up,1,0,6,,,,,`,
      expect: 0,
    },
  ]
  for (const c of cases) {
    const r = parseImport(c.csv, opts())
    if (c.expect === 'error') {
      assert.equal(r.ok, false, c.name)
      if (!r.ok) assert.match(r.error, /Strong or Hevy|no workouts/, c.name)
      continue
    }
    assert.ok(r.ok, c.name)
    assert.equal(r.preview.sessions[0]?.sets[0]?.weight_kg, c.expect, c.name)
  }
  const quoted = parseImport(
    `﻿${strongHead}\n2024-01-01 10:00:00,"The ""A"" day",30m,Pull Up,1,0,6,,,,,`,
    opts(),
  )
  assert.ok(quoted.ok)
  assert.equal(quoted.preview.sessions[0]?.day, 'The "A" day')
})

test('rows that cannot be imported are counted, not guessed: out of range, a future date, no reps or time', () => {
  const head =
    'Date,Workout Name,Duration,Exercise Name,Set Order,Weight,Reps,Distance,Seconds,Notes,Workout Notes,RPE'
  const rows = [
    '2024-01-01 10:00:00,A,30m,Pull Up,1,0,101,,,,,',
    '2024-01-01 10:00:00,A,30m,Pull Up,2,2000,5,,,,,',
    '2024-01-01 10:00:00,A,30m,Plank,1,0,0,,4000,,,',
    '2024-01-01 10:00:00,A,30m,Pull Up,3,0,0,,0,,,',
    '2030-01-01 10:00:00,A,30m,Pull Up,1,0,5,,,,,',
    'yesterday,A,30m,Pull Up,1,0,5,,,,,',
    '2024-01-01 10:00:00,A,30m,Pull Up,4,0,5,,,,,',
  ]
  const r = parseImport([head, ...rows].join('\n'), opts())
  assert.ok(r.ok)
  assert.equal(r.preview.otherSkipped, 6)
  assert.equal(r.preview.setCount, 1)
})

test('the client id of a workout is a UUID that depends only on the source, its start and its name', async () => {
  const a = await importClientId('strong', '2024-03-01 08:00:00|Pull')
  assert.match(a, /^[0-9a-f]{8}-[0-9a-f]{4}-8[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/)
  assert.equal(await importClientId('strong', '2024-03-01 08:00:00|Pull'), a)
  assert.notEqual(await importClientId('hevy', '2024-03-01 08:00:00|Pull'), a)
  assert.notEqual(await importClientId('strong', '2024-03-01 08:00:00|Push'), a)
})

test('batches hold at most 100 sessions and about 3000 sets, in order', () => {
  const session = (n: number, sets: number): ImportSession => ({
    sourceKey: String(n),
    day: 'D',
    started_at: '',
    logged_at: '',
    duration_seconds: 0,
    exercises_done: [],
    sets: Array.from({ length: sets }, (_, i) => ({
      exercise_key: 'k',
      set_index: i + 1,
      weight_kg: 0,
      reps: 1,
      seconds: null,
      rpe: null,
    })),
  })
  const sizes = (list: ImportSession[]) => importBatches(list).map((b) => b.length)
  assert.deepEqual(sizes(Array.from({ length: 250 }, (_, i) => session(i, 1))), [100, 100, 50])
  assert.deepEqual(sizes(Array.from({ length: 5 }, (_, i) => session(i, 1000))), [3, 2])
  assert.deepEqual(
    importBatches(Array.from({ length: 3 }, (_, i) => session(i, 1)))
      .flat()
      .map((s) => s.sourceKey),
    ['0', '1', '2'],
  )
})
