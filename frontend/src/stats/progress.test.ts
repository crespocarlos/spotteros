import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import type { SessionRow, SetRow } from '../types.ts'
import { bandsFor } from './bands.ts'
import {
  bodyProgress,
  canRate,
  deloadRange,
  durationPoints,
  durationTakeaway,
  e1rmTakeaway,
  effortPoints,
  effortTakeaway,
  exerciseProgress,
  hardSetsForWeek,
  heatmapSummary,
  type MuscleInfo,
  monthSummary,
  recentBodyRecords,
  recentRecords,
  unlockText,
  volumeTakeaway,
  weeklyVolume,
  weeklyWorkouts,
} from './progress.ts'
import { epley } from './records.ts'
import { shiftDay, weekStart } from './weeks.ts'

const session = (id: number, day: string, extra: Partial<SessionRow> = {}): SessionRow => ({
  id,
  workout: 'Workout 1',
  day: 'Upper',
  duration_seconds: 3000,
  logged_at: `${day}T12:00:00Z`,
  effort: null,
  user_id: null,
  exercise_end_at: null,
  ...extra,
})
const set = (
  sessionId: number,
  key: string,
  index: number,
  weight: number,
  reps: number,
): SetRow => ({
  exercise_key: key,
  session_id: sessionId,
  set_index: index,
  weight_kg: weight,
  reps,
  rpe: null,
})

describe('weeks', () => {
  it('weekStart is the Monday and shiftDay moves plain dates', () => {
    assert.equal(weekStart('2026-11-26'), '2026-11-23') // a Thursday
    assert.equal(weekStart('2026-11-23'), '2026-11-23')
    assert.equal(weekStart('2026-11-29'), '2026-11-23') // Sunday
    assert.equal(shiftDay('2026-12-30', 3), '2027-01-02')
    assert.equal(shiftDay('2026-03-01', -1), '2026-02-28')
  })
})

describe('weeklyWorkouts', () => {
  const today = '2026-11-26'
  it('says how many of the planned days this week were trained', () => {
    const w = weeklyWorkouts(['2026-11-23', '2026-11-24', '2026-11-25', '2026-11-16'], 3, today)
    assert.equal(w.thisWeek, 3)
    assert.equal(w.takeaway, 'You trained 3 of 3 planned days this week')
    assert.equal(w.weeks.length, 12)
    assert.equal(w.weeks[11]?.met, true)
    assert.equal(w.weeks[10]?.count, 1)
    assert.equal(w.weeks[10]?.met, false)
    assert.match(w.weeks[11]?.detail ?? '', /This week so far: 3 of 3 planned workouts/)
  })
  it('counts two workouts on one day once, and zero this week honestly', () => {
    const w = weeklyWorkouts(['2026-11-16', '2026-11-16'], 3, today)
    assert.equal(w.weeks[10]?.count, 1)
    assert.equal(w.takeaway, 'You trained 0 of 3 planned days this week')
    assert.match(w.summary, /met the plan in 0 of 12 weeks/)
  })
  it('uses the singular for a plan of one day', () => {
    assert.equal(
      weeklyWorkouts(['2026-11-24'], 1, today).takeaway,
      'You trained 1 of 1 planned day this week',
    )
  })
})

describe('effort', () => {
  const rated = (values: (number | null)[]): SessionRow[] =>
    values.map((e, i) => session(i + 1, `2026-11-${String(i + 1).padStart(2, '0')}`, { effort: e }))
  it('keeps only rated workouts', () => {
    assert.deepEqual(
      effortPoints(rated([3, null, 4])).map((p) => p.value),
      [3, 4],
    )
  })
  it('says the coach may start lighter only when each of the last two ratings is high', () => {
    assert.match(
      effortTakeaway(effortPoints(rated([2, 5, 5, 4.5, 5]))),
      /averaged 4\.9 out of 5, and your last two were very hard\. The coach may start your next block lighter/,
    )
    // A high average with a low latest rating is not what the coach reads: no claim about the coach.
    const high = effortTakeaway(effortPoints(rated([5, 5, 5, 3])))
    assert.match(high, /averaged 4\.5 out of 5: very hard\.$/)
    assert.doesNotMatch(high, /coach/)
    assert.match(
      effortTakeaway(effortPoints(rated([5, 2, 2, 2, 3]))),
      /averaged 2\.3 out of 5: easy\.$/,
    )
    assert.doesNotMatch(effortTakeaway(effortPoints(rated([5, 2, 2, 2, 3]))), /coach/)
    assert.match(
      effortTakeaway(effortPoints(rated([3, 3, 4]))),
      /averaged 3\.3 out of 5: a solid middle\.$/,
    )
    assert.equal(effortTakeaway([]), '')
  })
})

describe('duration against the plan', () => {
  const planned = new Map([['Upper', 50]])
  it('leaves out zeros and forgotten timers, like the coach', () => {
    const points = durationPoints(
      [
        session(1, '2026-11-01', { duration_seconds: 0 }),
        session(2, '2026-11-02', { duration_seconds: 7 * 3600 }),
        session(3, '2026-11-03', { duration_seconds: 3300 }),
      ],
      planned,
    )
    assert.equal(points.length, 1)
    assert.equal(points[0]?.minutes, 55)
    assert.equal(points[0]?.planned, 50)
    assert.match(points[0]?.detail ?? '', /55 min \(planned 50 min\)/)
  })
  it('compares the middle length to the plan', () => {
    const sessions = [3000, 3600, 3900].map((s, i) =>
      session(i + 1, `2026-11-0${i + 1}`, { duration_seconds: s }),
    )
    assert.equal(
      durationTakeaway(durationPoints(sessions, planned)),
      'Your last 3 workouts took 60 min, 10 min longer than the 50 min planned.',
    )
    assert.match(durationTakeaway(durationPoints(sessions, new Map())), /took 60 min, typically\.$/)
    assert.match(
      durationTakeaway(
        durationPoints([session(1, '2026-11-01', { duration_seconds: 3000 })], planned),
      ),
      /^Your last workout took 50 min, close to the 50 min planned\.$/,
    )
    assert.equal(
      durationTakeaway(
        durationPoints([session(1, '2026-11-01', { duration_seconds: 3000 })], new Map()),
      ),
      'Your last workout took 50 min.',
    )
  })
})

describe('estimated one-rep max', () => {
  it('uses Epley: weight times 1 + reps / 30, the weight itself for a single', () => {
    assert.equal(epley(100, 1), 100)
    assert.equal(epley(100, 10), 100 * (1 + 10 / 30))
  })
  const sessions = [
    session(1, '2026-11-02'),
    session(2, '2026-11-09'),
    session(3, '2026-11-16'),
    session(4, '2026-11-23'),
  ]
  const names = new Map([['bench', 'Bench press']])
  it('takes the best set of each workout and marks only real improvements', () => {
    const sets = [
      set(1, 'bench', 1, 60, 10), // 80
      set(1, 'bench', 2, 60, 8), // 76
      set(2, 'bench', 1, 62.5, 8), // 79.2
      set(3, 'bench', 1, 65, 8), // 82.3
      set(4, 'bench', 1, 100, 20), // too many reps: not counted
      set(4, 'bench', 2, 0, 12), // no weight: not counted
    ]
    const [bench] = exerciseProgress(sets, sessions, names)
    assert.equal(bench?.name, 'Bench press')
    assert.deepEqual(
      bench?.points.map((p) => p.value),
      [80, 79.2, 82.3],
    )
    assert.deepEqual(
      bench?.points.map((p) => p.pr),
      [false, false, true],
    )
    assert.equal(bench?.records, 1)
    assert.equal(bench?.best, 82.3)
    assert.match(bench?.points[2]?.detail ?? '', /a personal record/)
  })
  it('names an exercise the block does not know from its key', () => {
    const [ex] = exerciseProgress([set(1, 'cable-row', 1, 40, 10)], sessions, new Map())
    assert.equal(ex?.name, 'Cable row')
  })
  it('ignores sets of a workout it cannot place', () => {
    assert.deepEqual(exerciseProgress([set(99, 'bench', 1, 60, 5)], sessions, names), [])
  })
  it('counts the records of the last 30 days', () => {
    const sets = [set(1, 'bench', 1, 60, 5), set(3, 'bench', 1, 70, 5), set(4, 'bench', 1, 80, 5)]
    const progress = exerciseProgress(sets, sessions, names)
    const r = recentRecords(progress, '2026-11-26')
    assert.equal(r.count, 2)
    assert.equal(r.latest?.day, '2026-11-23')
    assert.equal(recentRecords(progress, '2027-03-01').count, 0)
  })
})

describe('weekly volume with the deload week', () => {
  const sessions = [session(1, '2026-11-10'), session(2, '2026-11-17'), session(3, '2026-11-24')]
  it('adds weight times reps per week and shades the deload week', () => {
    const sets = [
      set(1, 'a', 1, 50, 10),
      set(2, 'a', 1, 50, 10),
      set(2, 'a', 2, 50, 10),
      set(3, 'a', 1, 20, 10),
    ]
    const deload = deloadRange('2026-10-27') // days 22 to 28: 17 to 23 November
    assert.deepEqual(deload, [{ from: '2026-11-17', to: '2026-11-23' }])
    const weeks = weeklyVolume(sets, sessions, '2026-11-26', deload)
    const byStart = Object.fromEntries(weeks.map((w) => [w.start, w]))
    assert.equal(byStart['2026-11-09']?.load, 500)
    assert.equal(byStart['2026-11-16']?.load, 1000)
    assert.equal(byStart['2026-11-16']?.deload, true)
    assert.equal(byStart['2026-11-09']?.deload, false)
    assert.equal(byStart['2026-11-23']?.load, 200)
    assert.equal(weeks.filter((w) => w.deload).length, 1)
    assert.match(byStart['2026-11-16']?.detail ?? '', /deload week/)
  })
  it('without listed deload weeks the block shades its own last week, whatever its length', () => {
    assert.deepEqual(deloadRange('2026-10-27', undefined, '2026-11-23'), [
      { from: '2026-11-17', to: '2026-11-23' },
    ])
    assert.deepEqual(deloadRange('2026-10-27', undefined, '2026-11-09'), [
      { from: '2026-11-03', to: '2026-11-09' },
    ])
    assert.deepEqual(deloadRange('2026-10-27', undefined, '2026-12-21'), [
      { from: '2026-12-15', to: '2026-12-21' },
    ])
    assert.equal(deloadRange('2026-10-27', [7, 8], '2026-12-21').length, 2)
    assert.deepEqual(
      deloadRange('2026-10-27', [9], '2026-12-21'),
      [],
      'a week past the block is not shaded',
    )
  })
  it('an early deload shades week 3 as well as week 4', () => {
    assert.deepEqual(deloadRange('2026-10-27', [3, 4]), [
      { from: '2026-11-10', to: '2026-11-16' },
      { from: '2026-11-17', to: '2026-11-23' },
    ])
    assert.deepEqual(deloadRange('2026-10-27', undefined), deloadRange('2026-10-27', [4]))
    const weeks = weeklyVolume([], sessions, '2026-11-26', deloadRange('2026-10-27', [3, 4]))
    assert.deepEqual(
      weeks.filter((w) => w.deload).map((w) => w.start),
      ['2026-11-09', '2026-11-16'],
    )
  })
  it('a drop before the current block is never called a deload', () => {
    const weeks = weeklyVolume(
      [set(1, 'a', 1, 50, 10), set(2, 'a', 1, 20, 10)],
      sessions,
      '2026-11-26',
      deloadRange('2026-11-18'),
    )
    const takeaway = volumeTakeaway(weeks.slice(0, 3))
    assert.doesNotMatch(takeaway, /deload/i)
    assert.doesNotMatch(takeaway, /fail|miss/i)
  })
  it('puts the takeaway in words', () => {
    const w = (loads: number[], deload = false) =>
      loads.map((load, i) => ({
        start: String(i),
        label: '',
        load,
        deload: deload && i === loads.length - 1,
        detail: '',
      }))
    assert.equal(
      volumeTakeaway(w([1000, 1200])),
      'You lifted 1,200 kg this week, 20% more than last week.',
    )
    assert.equal(
      volumeTakeaway(w([1000, 800])),
      'You lifted 800 kg this week, 20% less than last week.',
    )
    assert.match(volumeTakeaway(w([1000, 600], true)), /deload week: lighter on purpose/)
    assert.equal(volumeTakeaway(w([1000, 0])), 'No sets logged yet this week.')
    assert.equal(volumeTakeaway(w([0, 500])), 'You lifted 500 kg this week.')
  })
})

describe('weekly hard sets per muscle group', () => {
  const sessions = [session(1, '2026-11-24'), session(2, '2026-11-17')]
  const muscles = new Map<string, MuscleInfo>([
    ['bench', { primary: ['Chest'], secondary: ['Triceps', 'Side-Delts'] }],
    ['row', { primary: ['Lats', 'Upper-Back'], secondary: [] }],
  ])
  const bands = bandsFor({ experience: 'intermediate', goal: 'hypertrophy' })
  it('counts the sets of the week against the coach range, once per group', () => {
    const sets = [
      ...Array.from({ length: 12 }, (_, i) => set(1, 'bench', i + 1, 60, 8)),
      ...Array.from({ length: 4 }, (_, i) => set(1, 'row', i + 1, 50, 10)),
      set(1, 'mystery', 1, 10, 10),
      set(2, 'bench', 1, 60, 8), // another week
    ]
    const h = hardSetsForWeek(sets, sessions, muscles, bands, '2026-11-23', true)
    const row = (g: string) => h.rows.find((r) => r.group === g)
    assert.equal(row('Chest')?.sets, 12)
    assert.equal(row('Triceps')?.sets, 6, 'secondary muscles count half a set, like the coach')
    assert.equal(row('Chest')?.status, 'within')
    assert.equal(row('Back')?.sets, 4, 'Lats and Upper-Back are one group, counted once per set')
    assert.equal(row('Back')?.status, 'below')
    assert.equal(h.unknownSets, 1)
    assert.match(h.takeaway, /below the weekly range so far this week/)
    assert.match(h.summary, /1 set of exercises outside this block are not counted/)
    assert.match(row('Back')?.detail ?? '', /4 hard sets against 10 to 16, below the range/)
  })
  it('reads what was logged, never the plan: a planned exercise nobody did counts for nothing (audit 1, 2)', () => {
    const planned = new Map<string, MuscleInfo>([
      ['bench', { primary: ['Chest'], secondary: [] }],
      ['curl', { primary: ['Biceps'], secondary: [] }],
    ])
    const h = hardSetsForWeek(
      [set(1, 'bench', 1, 60, 8)],
      sessions,
      planned,
      bands,
      '2026-11-23',
      true,
    )
    assert.equal(h.rows.find((r) => r.group === 'Biceps')?.sets, 0)
    assert.equal(h.rows.find((r) => r.group === 'Chest')?.sets, 1)
  })
  it('sets of exercises with no known muscles say the groups appear from the next block', () => {
    const h = hardSetsForWeek(
      [set(1, 'old-name', 1, 50, 10)],
      sessions,
      new Map(),
      bands,
      '2026-11-23',
      true,
    )
    assert.equal(h.takeaway, 'Your muscle groups appear from your next block.')
    assert.equal(h.unknownSets, 1)
    assert.doesNotMatch(h.summary, /not counted/)
  })
  it('a legacy block resolves once it is keyed like its sets: the same key finds the muscles', () => {
    const legacy = new Map<string, MuscleInfo>([
      ['barbell-bench-press', { primary: ['Chest'], secondary: [] }],
    ])
    const h = hardSetsForWeek(
      [set(1, 'barbell-bench-press', 1, 60, 8)],
      sessions,
      legacy,
      bands,
      '2026-11-23',
      true,
    )
    assert.equal(h.rows.find((r) => r.group === 'Chest')?.sets, 1)
    assert.equal(h.unknownSets, 0)
  })
  it('says so when nothing was logged, and names calves only when they are banded', () => {
    const h = hardSetsForWeek([], sessions, muscles, bands, '2026-11-09', false)
    assert.equal(h.takeaway, 'No sets logged that week.')
    assert.equal(h.rows.length, 10)
  })
})

describe('bodyweight reps and timed holds', () => {
  const sessions = [session(1, '2026-11-02'), session(2, '2026-11-09'), session(3, '2026-11-16')]
  const body = (
    sessionId: number,
    key: string,
    index: number,
    reps: number | null,
    seconds: number | null,
    weight = 0,
  ): SetRow => ({
    exercise_key: key,
    session_id: sessionId,
    set_index: index,
    weight_kg: weight,
    reps,
    seconds,
    rpe: null,
  })
  const names = new Map([
    ['push-up', 'Push-up'],
    ['plank', 'Plank'],
  ])
  // A mixed history: a weighted lift, bodyweight reps and holds in the same workouts.
  const sets: SetRow[] = [
    set(1, 'bench', 1, 60, 8),
    body(1, 'push-up', 1, 12, null),
    body(1, 'push-up', 2, 10, null),
    body(1, 'plank', 1, null, 40),
    body(2, 'push-up', 1, 15, null),
    body(2, 'plank', 1, null, 35),
    body(3, 'push-up', 1, 14, null),
    body(3, 'plank', 1, null, 50),
    body(3, 'pull-up', 1, 5, null, 10),
  ]

  it('estimated one-rep max counts only weight and reps sets above 0 kg (a belted pull-up included)', () => {
    const keys = exerciseProgress(sets, sessions, names).map((e) => e.key)
    assert.deepEqual(keys.sort(), ['bench', 'pull-up'])
  })
  it('the best set of each workout, with records by most reps or longest hold', () => {
    const { reps, holds } = bodyProgress(sets, sessions, names)
    assert.deepEqual(
      reps.map((e) => e.key),
      ['push-up'],
    )
    const pushUp = reps[0]
    assert.deepEqual(
      pushUp?.points.map((p) => [p.value, p.pr]),
      [
        [12, false],
        [15, true],
        [14, false],
      ],
    )
    assert.equal(pushUp?.best, 15)
    assert.equal(pushUp?.records, 1)
    assert.equal(pushUp?.unit, 'reps')
    const plank = holds[0]
    assert.equal(plank?.unit, 'seconds')
    assert.deepEqual(
      plank?.points.map((p) => [p.value, p.pr]),
      [
        [40, false],
        [35, false],
        [50, true],
      ],
    )
    assert.equal(plank?.name, 'Plank')
    assert.equal(recentBodyRecords({ reps, holds }, '2026-11-20'), 2)
    assert.equal(recentBodyRecords({ reps, holds }, '2026-12-30'), 0)
  })
  it('weekly volume ignores sets without reps, and hard sets count every kind of set', () => {
    const weeks = weeklyVolume(sets, sessions, '2026-11-18', [])
    const byStart = Object.fromEntries(weeks.map((w) => [w.start, w.load]))
    assert.equal(byStart['2026-11-02'], 480)
    assert.equal(byStart['2026-11-16'], 50, 'only the belted pull-up (10 kg x 5)')
    const muscles = new Map<string, MuscleInfo>([
      ['push-up', { primary: ['Chest'], secondary: [] }],
      ['plank', { primary: ['Abs'], secondary: [] }],
    ])
    const bands = bandsFor({ experience: 'intermediate', goal: 'hypertrophy' })
    const h = hardSetsForWeek(sets, sessions, muscles, bands, '2026-11-02', false)
    assert.equal(h.rows.find((r) => r.group === 'Chest')?.sets, 2)
    assert.equal(h.rows.find((r) => r.group === 'Abs')?.sets, 1, 'a hold is a hard set')
  })
})

describe('the list and the alternatives', () => {
  it('an unrated workout can be rated for 24 hours', () => {
    const logged = '2026-11-25T10:00:00Z'
    const at = (h: number) => Date.parse(logged) + h * 3600_000
    assert.equal(canRate({ effort: null, logged_at: logged }, at(23)), true)
    assert.equal(canRate({ effort: null, logged_at: logged }, at(24)), false)
    assert.equal(canRate({ effort: 3, logged_at: logged }, at(1)), false)
    assert.equal(canRate({ effort: null, logged_at: logged }, at(-1)), false)
  })
  it('unlock text counts what is missing', () => {
    assert.equal(unlockText(1, 3), 'Log 2 more workouts to see this chart (1 of 3 so far).')
    assert.equal(unlockText(2, 3), 'Log 1 more workout to see this chart (2 of 3 so far).')
    assert.equal(unlockText(3, 3), '')
    assert.equal(
      unlockText(0, 3, 'rated workout'),
      'Log 3 more rated workouts to see this chart (0 of 3 so far).',
    )
  })
  it('describes the calendar and the heatmap in words', () => {
    assert.equal(monthSummary('November 2026', []), 'November 2026: no workouts.')
    assert.equal(
      monthSummary('November 2026', [2, 4]),
      'November 2026: 2 workout days, on the 2, 4.',
    )
    assert.equal(
      heatmapSummary(['2026-10-01', '2026-10-05', '2026-11-02']),
      '3 workouts in the last 6 months, most in Oct (2).',
    )
    assert.equal(heatmapSummary([]), 'No workouts in the last 6 months.')
  })
})

describe('in pounds', () => {
  it('the sentences convert, the numbers stay kilograms', () => {
    const sessions = [session(1, '2026-11-10'), session(2, '2026-11-17')]
    const names = new Map([['bench', 'Bench press']])
    const sets = [set(1, 'bench', 1, 100, 1), set(2, 'bench', 1, 105, 1)]
    const [bench] = exerciseProgress(sets, sessions, names, 'lb')
    const weeks = weeklyVolume(sets, sessions, '2026-11-18', [], { unit: 'lb' })
    const now = weeks[weeks.length - 1]
    const cases: [actual: unknown, expected: unknown][] = [
      [bench?.best, 105],
      [
        bench?.points[1]?.detail,
        '17 Nov: Bench press, about 231.5 lb for one rep, a personal record',
      ],
      // A 5 kg gain reads about 11 lb, from the two shown values (231.5 - 220.5).
      [
        bench && e1rmTakeaway(bench, 'lb'),
        'Bench press: about 231.5 lb for one rep, up 11 lb since 10 Nov, with 1 personal record.',
      ],
      [now?.load, 105],
      [now?.detail, 'This week so far: 231 lb lifted'],
      [volumeTakeaway(weeks, 'lb'), 'You lifted 231 lb this week, 5% more than last week.'],
    ]
    for (const [actual, expected] of cases) assert.equal(actual, expected)
  })
})
