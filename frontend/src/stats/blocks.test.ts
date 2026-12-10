import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import type { Schedule, SessionRow } from '../types.ts'
import { groupSessionsIntoBlocks, rangeLabel, workoutTitle } from './blocks.ts'
import { setDayZone } from './localDay.ts'
import { shiftDay } from './weeks.ts'

const session = (id: number, day: string, extra: Partial<SessionRow> = {}): SessionRow => ({
  id,
  workout: 'Workout 1',
  day: '1 - Upper',
  duration_seconds: 3000,
  logged_at: `${day}T12:00:00Z`,
  effort: null,
  user_id: null,
  exercise_end_at: null,
  ...extra,
})

const schedule = (extra: Partial<Schedule> = {}): Schedule => ({
  title: 'Workout 9',
  from_date: '2026-11-08',
  to_date: '2026-12-05',
  block_id: 9,
  days: [
    { title: 'A', exercises: [] },
    { title: 'B', exercises: [] },
    { title: 'C', exercises: [] },
    { title: 'Bonus', exercises: [] },
  ],
  ...extra,
})

describe('workoutTitle', () => {
  it('drops the leading day number and writes dashes as en dashes', () => {
    assert.equal(
      workoutTitle('1 - Upper Body - Chest and Triceps'),
      'Upper Body – Chest and Triceps',
    )
    assert.equal(workoutTitle('3. Legs'), 'Legs')
    assert.equal(workoutTitle('Full body'), 'Full body')
    assert.equal(workoutTitle('2024 Strength'), '2024 Strength')
    assert.equal(workoutTitle('4'), '4')
  })
})

describe('rangeLabel', () => {
  it('shows the range, and the year only across two years', () => {
    assert.equal(rangeLabel('2026-11-08', '2026-12-05'), '8 Nov – 5 Dec')
    assert.equal(rangeLabel('2025-12-29', '2026-01-25'), '29 Dec 2025 – 25 Jan 2026')
    assert.equal(rangeLabel('2026-11-08', '2026-11-08'), '8 Nov')
  })
})

describe('groupSessionsIntoBlocks', () => {
  it('always has the current block, with its plan, even with no workout', () => {
    const [cur, ...more] = groupSessionsIntoBlocks([], schedule())
    assert.equal(more.length, 0)
    assert.ok(cur)
    assert.equal(cur.current, true)
    assert.equal(cur.label, 'Block 9')
    assert.equal(cur.done, 0)
    // 3 core days (the bonus day does not count) times 4 weeks.
    assert.equal(cur.planned, 12)
    assert.equal(cur.plannedKnown, true)
    assert.equal(cur.effortAvg, null)
    assert.equal(cur.medianMinutes, null)
  })

  it('puts sessions with the same block_id in one block, whatever the title', () => {
    const rows = [
      session(1, '2026-09-01', { block_id: 7, workout: 'Workout 7' }),
      session(2, '2026-09-03', { block_id: 7, workout: 'Workout 7' }),
      session(3, '2026-09-30', { block_id: 8, workout: 'Workout 8' }),
      session(4, '2026-11-09', { block_id: 9, workout: 'Workout 9' }),
    ]
    const g = groupSessionsIntoBlocks(rows, schedule())
    assert.deepEqual(
      g.map((b) => [b.label, b.done, b.derived, b.current]),
      [
        ['Block 9', 1, false, true],
        ['Block 8', 1, false, false],
        ['Block 7', 2, false, false],
      ],
    )
    const b7 = g[2]
    assert.equal(b7?.from, '2026-09-01')
    assert.equal(b7?.to, '2026-09-03')
    assert.equal(b7?.plannedKnown, false)
  })

  it('uses the schedule dates and plan for the current block', () => {
    const g = groupSessionsIntoBlocks([session(1, '2026-11-10', { block_id: 9 })], schedule())
    assert.equal(g[0]?.from, '2026-11-08')
    assert.equal(g[0]?.to, '2026-12-05')
    assert.equal(g[0]?.planned, 12)
  })

  it('adds a session without block_id to the current block by title or by date', () => {
    const rows = [
      session(1, '2026-11-09', { block_id: 9, workout: 'Workout 9' }),
      session(2, '2026-11-11', { workout: 'Workout 9' }),
      session(3, '2026-11-12', { workout: 'Something else' }),
    ]
    const g = groupSessionsIntoBlocks(rows, schedule())
    assert.equal(g.length, 1)
    assert.equal(g[0]?.done, 3)
  })

  it('adds a session without block_id to the only block with ids that has its title', () => {
    const rows = [
      session(1, '2026-10-01', { block_id: 8, workout: 'Workout 8' }),
      session(2, '2026-10-03', { workout: 'Workout 8' }),
    ]
    const g = groupSessionsIntoBlocks(rows, schedule())
    assert.equal(g.find((b) => b.blockId === 8)?.done, 2)
    assert.equal(g.length, 2)
  })

  it('cuts sessions without ids by title', () => {
    const rows = [
      session(1, '2026-08-01', { workout: 'Workout 1' }),
      session(2, '2026-08-04', { workout: 'Workout 1' }),
      session(3, '2026-08-08', { workout: 'Workout 2' }),
    ]
    const g = groupSessionsIntoBlocks(rows, schedule())
    assert.deepEqual(
      g.map((b) => [b.label, b.done, b.derived]),
      [
        ['Block 9', 0, false],
        ['Block 2', 1, true],
        ['Block 1', 2, true],
      ],
    )
  })

  it('splits a reused title at a gap of exactly 10 days but not 9', () => {
    const nine = groupSessionsIntoBlocks(
      [
        session(1, '2026-08-01', { workout: 'Starter plan' }),
        session(2, '2026-08-10', { workout: 'Starter plan' }),
      ],
      schedule(),
    )
    assert.equal(nine.filter((b) => b.derived).length, 1)
    const ten = groupSessionsIntoBlocks(
      [
        session(1, '2026-08-01', { workout: 'Starter plan' }),
        session(2, '2026-08-11', { workout: 'Starter plan' }),
      ],
      schedule(),
    )
    assert.equal(ten.filter((b) => b.derived).length, 2)
  })

  it('cuts titleless sessions in 28-day windows from the first one', () => {
    const rows = [0, 7, 14, 21, 27, 33, 40].map((n, i) =>
      session(i + 1, shiftDay('2026-07-01', n), { workout: '' }),
    )
    const g = groupSessionsIntoBlocks(rows, schedule()).filter((b) => b.derived)
    assert.deepEqual(
      g.map((b) => b.done),
      [2, 5],
    )
    // Two groups with the same name tell themselves apart by their dates.
    assert.deepEqual(
      g.map((b) => b.label),
      ['Earlier workouts (3 Aug – 10 Aug)', 'Earlier workouts (1 Jul – 28 Jul)'],
    )
    assert.ok(g.every((b) => b.label.startsWith('Earlier workouts (') && b.labelHasRange))
  })

  it('makes a block of one session', () => {
    const g = groupSessionsIntoBlocks([session(1, '2026-08-01')], schedule())
    const old = g[1]
    assert.equal(old?.done, 1)
    assert.equal(old?.planned, 1)
    assert.equal(old?.from, old?.to)
  })

  it('mixes block_id and null sessions of different blocks', () => {
    const rows = [
      session(1, '2026-08-01', { workout: 'Workout 1' }),
      session(2, '2026-08-03', { workout: 'Workout 1' }),
      session(3, '2026-09-10', { workout: 'Workout 2', block_id: 2 }),
      session(4, '2026-09-12', { workout: 'Workout 2', block_id: 2 }),
      session(5, '2026-11-09', { workout: 'Workout 9', block_id: 9 }),
    ]
    const g = groupSessionsIntoBlocks(rows, schedule())
    assert.deepEqual(
      g.map((b) => b.label),
      ['Block 9', 'Block 2', 'Block 1'],
    )
  })

  it('averages the effort of the rated workouts and takes the median of the counted durations', () => {
    const rows = [
      session(1, '2026-11-09', { block_id: 9, effort: 4, duration_seconds: 3000 }),
      session(2, '2026-11-10', { block_id: 9, effort: 3, duration_seconds: 0 }),
      session(3, '2026-11-11', { block_id: 9, effort: null, duration_seconds: 7 * 3600 }),
      session(4, '2026-11-12', { block_id: 9, effort: 5, duration_seconds: 3600 }),
    ]
    const cur = groupSessionsIntoBlocks(rows, schedule())[0]
    assert.equal(cur?.done, 4)
    assert.equal(cur?.effortAvg, 4)
    // 50 and 60 minutes count: the median is 55.
    assert.equal(cur?.medianMinutes, 55)
  })

  it('estimates the plan of an older block from its weeks and never below what was done', () => {
    const days = [
      '2026-09-07',
      '2026-09-09',
      '2026-09-11',
      '2026-09-14',
      '2026-09-16',
      '2026-09-18',
      '2026-09-21',
      '2026-09-23',
      '2026-09-25',
      '2026-09-28',
      '2026-09-30',
      '2026-10-02',
    ]
    const rows = days.map((d, i) => session(i + 1, d, { block_id: 5, workout: 'Workout 5' }))
    const b = groupSessionsIntoBlocks(rows, schedule())[1]
    assert.equal(b?.planned, 12)
    assert.equal(b?.done, 12)
    const dense = days.map((d, i) => session(i + 1, d, { block_id: 5, workout: 'Workout 5' }))
    dense.push(session(99, '2026-09-08', { block_id: 5, workout: 'Workout 5' }))
    assert.ok((groupSessionsIntoBlocks(dense, schedule())[1]?.planned ?? 0) >= 13)
  })

  it("buckets days in the person's time zone", () => {
    // 23:30 UTC on 7 Nov is already 8 Nov in Sydney: the first day of the current block.
    const row = session(1, '2026-11-07', { workout: 'Other', logged_at: '2026-11-07T23:30:00Z' })
    setDayZone('Australia/Sydney')
    try {
      assert.equal(groupSessionsIntoBlocks([row], schedule())[0]?.done, 1)
    } finally {
      setDayZone(null)
    }
    setDayZone('UTC')
    try {
      assert.equal(groupSessionsIntoBlocks([row], schedule())[0]?.done, 0)
    } finally {
      setDayZone(null)
    }
  })

  it('drops a session whose time is not a date', () => {
    const g = groupSessionsIntoBlocks([session(1, '2026-08-01', { logged_at: 'nope' })], schedule())
    assert.equal(g.length, 1)
  })
})

// The shape of the e2e persona: 55 workouts about every 1.67 days, ending yesterday; the newest block
// carries ids, the one before has ids, the two before are old rows without them.
describe('the persona history', () => {
  const today = '2026-11-26'
  const rows: SessionRow[] = []
  let ago = 1
  for (let i = 0; i < 55; i += 1) {
    rows.push({ ...session(55 - i, shiftDay(today, -ago)), workout: 'x' })
    ago += i % 3 === 0 ? 1 : 2
  }
  rows.reverse()
  const withBlocks = rows.map((s) => {
    const back = Math.round(
      (Date.parse(`${today}T12:00:00Z`) - Date.parse(s.logged_at)) / 86_400_000,
    )
    const [workout, id] =
      back <= 10
        ? ['Workout 3', 3]
        : back <= 38
          ? ['Workout 2', 2]
          : back <= 66
            ? ['Workout 1', null]
            : ['Starter plan', null]
    return { ...s, workout: workout as string, block_id: id as number | null }
  })
  const current = schedule({
    title: 'Workout 3',
    block_id: 3,
    from_date: shiftDay(today, -10),
    to_date: shiftDay(today, 17),
  })

  it('groups into the four blocks, newest first, and snapshots them', () => {
    const g = groupSessionsIntoBlocks(withBlocks, current)
    assert.equal(
      g.reduce((n, b) => n + b.done, 0),
      55,
    )
    assert.deepEqual(
      g.map((b) => ({ label: b.label, done: b.done, derived: b.derived, current: b.current })),
      [
        { label: 'Block 3', done: 6, derived: false, current: true },
        { label: 'Block 2', done: 17, derived: false, current: false },
        { label: 'Block 1', done: 17, derived: true, current: false },
        { label: 'Starter plan', done: 15, derived: true, current: false },
      ],
    )
  })
})

// What the owner's real history looked like: a numbered block paused for weeks, its sessions without ids.
describe('numbered titles are the block identity', () => {
  const at = (id: number, day: string, workout: string, extra: Partial<SessionRow> = {}) =>
    session(id, day, { workout, ...extra })

  it('keeps one block when the same "Workout N" has a gap of 19 days', () => {
    const rows = [
      at(1, '2026-10-11', 'Workout 26'),
      at(2, '2026-10-12', 'Workout 26'),
      at(3, '2026-10-31', 'Workout 26'),
      at(4, '2026-11-02', 'Workout 26'),
      at(5, '2026-11-04', 'Workout 26'),
    ]
    const g = groupSessionsIntoBlocks(rows, schedule()).filter((b) => !b.current)
    assert.equal(g.length, 1)
    assert.equal(g[0]?.label, 'Block 26')
    assert.equal(g[0]?.done, 5)
    assert.equal(g[0]?.from, '2026-10-11')
    assert.equal(g[0]?.to, '2026-11-04')
  })

  it('does the same for blocks 23, 22, 21 and 20, with no duplicate label', () => {
    const rows: SessionRow[] = []
    let id = 1
    for (const n of [20, 21, 22, 23, 26]) {
      const start = shiftDay('2026-01-01', n * 5)
      for (const gap of [0, 2, 21, 23, 25])
        rows.push(at(id++, shiftDay(start, gap), `Workout ${n}`))
    }
    const g = groupSessionsIntoBlocks(rows, schedule()).filter((b) => !b.current)
    assert.deepEqual(
      g.map((b) => [b.label, b.done]).sort(),
      [20, 21, 22, 23, 26].map((n) => [`Block ${n}`, 5]).sort(),
    )
  })

  it('still splits a reusable title like "Starter plan" at a 10-day gap', () => {
    const rows = [
      at(1, '2026-03-01', 'Starter plan'),
      at(2, '2026-03-03', 'Starter plan'),
      at(3, '2026-03-20', 'Starter plan'),
    ]
    const g = groupSessionsIntoBlocks(rows, schedule()).filter((b) => !b.current)
    assert.deepEqual(
      g.map((b) => b.done),
      [1, 2],
    )
    assert.ok(g.every((b) => b.labelHasRange))
  })

  it('joins a numbered title with and without block_id into the block with the id', () => {
    const rows = [
      at(1, '2026-05-01', 'Workout 5', { block_id: 5 }),
      at(2, '2026-05-03', 'Workout 5', { block_id: 5 }),
      at(3, '2026-07-20', 'Workout 5'),
    ]
    const g = groupSessionsIntoBlocks(rows, schedule()).filter((b) => !b.current)
    assert.equal(g.length, 1)
    assert.equal(g[0]?.done, 3)
    assert.equal(g[0]?.blockId, 5)
  })

  it('keeps two ids with the same title apart, with distinct labels, and gives a loose session the nearer', () => {
    const rows = [
      at(1, '2026-02-01', 'Workout 4', { block_id: 40 }),
      at(2, '2026-04-01', 'Workout 4', { block_id: 41 }),
      at(3, '2026-04-20', 'Workout 4'),
    ]
    const g = groupSessionsIntoBlocks(rows, schedule()).filter((b) => !b.current)
    assert.equal(g.length, 2)
    assert.equal(new Set(g.map((b) => b.label)).size, 2)
    assert.equal(g.find((b) => b.blockId === 41)?.done, 2)
  })

  it('estimates a paused block from its active weeks, not its span', () => {
    // 4 workouts a week for 2 weeks, 5 weeks of pause, then 4 workouts in one week.
    const days = [
      '2026-01-05',
      '2026-01-06',
      '2026-01-08',
      '2026-01-09',
      '2026-01-12',
      '2026-01-13',
      '2026-01-15',
      '2026-01-16',
      '2026-02-23',
      '2026-02-24',
      '2026-02-26',
      '2026-02-27',
    ]
    const rows = days.map((d, i) => at(i + 1, d, 'Workout 3'))
    const b = groupSessionsIntoBlocks(rows, schedule()).find((x) => !x.current)
    assert.equal(b?.done, 12)
    // 3 active weeks of 4: 12, not 4 x 8 weeks.
    assert.equal(b?.planned, 12)
    assert.equal(b?.plannedKnown, false)
    const sparse = groupSessionsIntoBlocks(
      [at(1, '2026-01-05', 'Workout 3'), at(2, '2026-05-05', 'Workout 3')],
      schedule(),
    )
    assert.equal(sparse.find((x) => !x.current)?.planned, 2)
  })

  it('caps the active weeks at 4', () => {
    const rows = [0, 7, 14, 21, 28, 35].map((n, i) =>
      at(i + 1, shiftDay('2026-01-05', n), 'Workout 3'),
    )
    assert.equal(groupSessionsIntoBlocks(rows, schedule()).find((x) => !x.current)?.planned, 6)
  })

  it('lets an 8-week past block count up to 8 active weeks', () => {
    // Weeks run Monday to Sunday from 2026-01-05: three workouts in each of the first six, one in the last two.
    const perWeek = [3, 3, 3, 3, 3, 3, 1, 1]
    const days = perWeek.flatMap((n, w) =>
      (n === 3 ? [0, 2, 4] : [6]).map((d) => shiftDay('2026-01-05', 7 * w + d)),
    )
    const rows = days.map((d, i) => at(i + 1, d, 'Workout 3'))
    const b = groupSessionsIntoBlocks(rows, schedule()).find((x) => !x.current)
    assert.equal(b?.done, 20)
    // median 3 per week x 8 active weeks (a cap of 4 would give 12, floored to 20).
    assert.equal(b?.planned, 24)
  })

  it('never gives two groups the same label, over many shapes of history', () => {
    const titles = ['Workout 1', 'Workout 2', 'Starter plan', '', 'Workout 9', 'Workout 12']
    let seed = 7
    const rand = (n: number): number => {
      seed = (seed * 1103515245 + 12345) % 2147483648
      return seed % n
    }
    for (let round = 0; round < 60; round += 1) {
      const rows: SessionRow[] = []
      const count = 5 + rand(60)
      for (let i = 0; i < count; i += 1) {
        const block_id = rand(3) === 0 ? 1 + rand(14) : null
        rows.push(
          at(i + 1, shiftDay('2026-01-01', rand(300)), titles[rand(titles.length)] ?? '', {
            block_id,
          }),
        )
      }
      const g = groupSessionsIntoBlocks(rows, schedule())
      assert.equal(new Set(g.map((b) => b.label)).size, g.length, `round ${round}`)
      assert.equal(
        g.reduce((n, b) => n + b.done, 0),
        count,
        `round ${round}: every session once`,
      )
    }
  })
})
