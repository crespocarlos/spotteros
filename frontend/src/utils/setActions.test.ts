// The swipe semantics shared by card variants A, B and C (and the circles): see utils/setActions.ts.
import assert from 'node:assert/strict'
import { beforeEach, describe, it } from 'node:test'
import { restoreSets, swipeConfirm, swipeKey, swipeUndo, toggleSet } from './setActions.ts'
import { type Control, packConfirmed, payloadSets } from './setEntries.ts'
import { setsStore } from './setsStore.ts'

const store = new Map<string, string>()
Object.assign(globalThis, {
  localStorage: {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
    removeItem: (k: string) => void store.delete(k),
  },
})

const ROW = 'day-0-ex-0'
const ctl: Control = { weight: 60, reps: 8, seconds: 30, weighted: false }
const done = (i: number): boolean => setsStore.get(ROW)[i]?.done === true

beforeEach(() => {
  store.clear()
  setsStore.reset()
  setsStore.bind('block-1')
})

describe('swipeConfirm', () => {
  it('confirms every set not yet confirmed with the current numbers', () => {
    assert.deepEqual(swipeConfirm(ROW, 4, 'weight_reps', ctl), [0, 1, 2, 3])
    for (let i = 0; i < 4; i += 1) assert.equal(done(i), true)
    assert.deepEqual(setsStore.get(ROW)[2], { weight: 60, reps: 8, done: true })
  })

  it('keeps the sets confirmed by hand and fills only the rest', () => {
    toggleSet(ROW, 0, 'weight_reps', { ...ctl, weight: 62.5, reps: 7 })
    toggleSet(ROW, 1, 'weight_reps', ctl)
    assert.deepEqual(swipeConfirm(ROW, 4, 'weight_reps', ctl), [2, 3])
    assert.deepEqual(setsStore.get(ROW)[0], { weight: 62.5, reps: 7, done: true })
    assert.deepEqual(setsStore.get(ROW)[1], { weight: 60, reps: 8, done: true })
  })

  it('does nothing when every set is already confirmed', () => {
    swipeConfirm(ROW, 3, 'weight_reps', ctl)
    assert.deepEqual(swipeConfirm(ROW, 3, 'weight_reps', ctl), [])
  })

  it('logs a bodyweight set without weight and a timed set with seconds', () => {
    swipeConfirm(ROW, 2, 'reps', ctl)
    assert.deepEqual(setsStore.get(ROW)[0], { weight: 0, reps: 8, done: true })
    setsStore.reset()
    setsStore.bind('block-2')
    swipeConfirm(ROW, 2, 'time', ctl)
    assert.deepEqual(setsStore.get(ROW)[1], { weight: 0, reps: 0, seconds: 30, done: true })
  })
})

describe('swipeUndo', () => {
  it('unconfirms exactly the sets the swipe confirmed and keeps the hand-confirmed ones', () => {
    toggleSet(ROW, 0, 'weight_reps', ctl)
    swipeConfirm(ROW, 4, 'weight_reps', ctl)
    assert.deepEqual(swipeUndo(ROW), [1, 2, 3])
    assert.equal(done(0), true)
    for (const i of [1, 2, 3]) assert.equal(done(i), false)
    // The record is spent: a second swipe back changes nothing.
    assert.deepEqual(swipeUndo(ROW), [])
    assert.equal(done(0), true)
  })

  it('leaves a set alone once a tap took it out of the swipe record, and never leaves a gap', () => {
    swipeConfirm(ROW, 3, 'weight_reps', ctl)
    toggleSet(ROW, 1, 'weight_reps', ctl) // off, with set 3
    toggleSet(ROW, 1, 'weight_reps', ctl) // on, by hand: the record ends
    assert.deepEqual(swipeUndo(ROW), [])
    assert.deepEqual([done(0), done(1), done(2)], [true, true, false])
  })

  it('a swipe and its swipe back never leave a hole, whatever was tapped between', () => {
    toggleSet(ROW, 0, 'weight_reps', ctl)
    swipeConfirm(ROW, 5, 'weight_reps', ctl)
    toggleSet(ROW, 3, 'weight_reps', ctl) // off: sets 4 and 5 go too
    assert.equal(prefix(), 3)
    swipeUndo(ROW)
    assert.equal(prefix(), 1)
  })

  it('keeps everything when the person confirmed every set by hand', () => {
    for (let i = 0; i < 3; i += 1) toggleSet(ROW, i, 'weight_reps', ctl)
    assert.deepEqual(swipeUndo(ROW), [])
    for (let i = 0; i < 3; i += 1) assert.equal(done(i), true)
  })

  it('survives a reload: the record is part of the draft', () => {
    swipeConfirm(ROW, 3, 'weight_reps', ctl)
    setsStore.reset()
    setsStore.bind('block-1')
    assert.deepEqual(swipeUndo(ROW), [0, 1, 2])
  })
})

/** How many sets are confirmed, and none of them after a hole (-1 when there is a hole). */
const prefix = (): number => {
  const flags = Array.from({ length: 6 }, (_, i) => done(i))
  const n = flags.filter(Boolean).length
  return flags.slice(0, n).every(Boolean) ? n : -1
}

describe('toggleSet', () => {
  it('confirms the next set only, in order', () => {
    assert.deepEqual(toggleSet(ROW, 0, 'weight_reps', ctl), { kind: 'confirmed' })
    assert.deepEqual(toggleSet(ROW, 1, 'weight_reps', ctl), { kind: 'confirmed' })
    assert.equal(prefix(), 2)
  })

  it('a tap on a later set confirms nothing and names the set to tap', () => {
    assert.deepEqual(toggleSet(ROW, 3, 'weight_reps', ctl), { kind: 'blocked', next: 0 })
    assert.equal(setsStore.get(ROW).filter((e) => e?.done).length, 0)
    toggleSet(ROW, 0, 'weight_reps', ctl)
    assert.deepEqual(toggleSet(ROW, 2, 'weight_reps', ctl), { kind: 'blocked', next: 1 })
    assert.deepEqual(toggleSet(ROW, 3, 'weight_reps', ctl), { kind: 'blocked', next: 1 })
    assert.equal(prefix(), 1)
  })

  it('undoing the last confirmed set takes back only that one', () => {
    for (let i = 0; i < 3; i += 1) toggleSet(ROW, i, 'weight_reps', ctl)
    const r = toggleSet(ROW, 2, 'weight_reps', ctl)
    assert.equal(r.kind === 'undone' && r.cleared.length, 1)
    assert.equal(prefix(), 2)
  })

  it('undoing an earlier set takes back it and every set after it; Undo restores them as they were', () => {
    toggleSet(ROW, 0, 'weight_reps', { ...ctl, weight: 50, reps: 10 })
    toggleSet(ROW, 1, 'weight_reps', { ...ctl, weight: 55, reps: 9 })
    toggleSet(ROW, 2, 'weight_reps', { ...ctl, weight: 60, reps: 8 })
    toggleSet(ROW, 3, 'weight_reps', { ...ctl, weight: 62.5, reps: 6 })
    const r = toggleSet(ROW, 1, 'weight_reps', ctl)
    assert.equal(r.kind, 'undone')
    if (r.kind !== 'undone') return
    assert.deepEqual(
      r.cleared.map((c) => c.index),
      [1, 2, 3],
    )
    assert.equal(prefix(), 1)
    assert.equal(restoreSets(ROW, r.cleared), true)
    assert.equal(prefix(), 4)
    assert.deepEqual(setsStore.get(ROW)[2], { weight: 60, reps: 8, done: true })
    assert.deepEqual(setsStore.get(ROW)[3], { weight: 62.5, reps: 6, done: true })
  })

  it('Undo restores nothing once another set was confirmed in between', () => {
    for (let i = 0; i < 3; i += 1) toggleSet(ROW, i, 'weight_reps', ctl)
    const r = toggleSet(ROW, 1, 'weight_reps', ctl)
    toggleSet(ROW, 1, 'weight_reps', { ...ctl, reps: 3 })
    if (r.kind === 'undone') assert.equal(restoreSets(ROW, r.cleared), false)
    assert.equal(prefix(), 2)
    assert.equal(setsStore.get(ROW)[1]?.reps, 3)
  })

  it('undo, then confirm again in order, keeps the numbers 1..n', () => {
    for (let i = 0; i < 4; i += 1) toggleSet(ROW, i, 'weight_reps', ctl)
    toggleSet(ROW, 1, 'weight_reps', ctl)
    assert.deepEqual(toggleSet(ROW, 3, 'weight_reps', ctl), { kind: 'blocked', next: 1 })
    for (let i = 1; i < 4; i += 1) toggleSet(ROW, i, 'weight_reps', ctl)
    assert.deepEqual(
      payloadSets([{ key: 'k', row: setsStore.get(ROW) }]).map((s) => s.set_index),
      [1, 2, 3, 4],
    )
  })

  it('keeps the swipe record out of the sent sets (only the exercise rows are sent)', () => {
    swipeConfirm(ROW, 2, 'weight_reps', ctl)
    assert.equal(setsStore.get(swipeKey(ROW)).length, 2)
    assert.equal(setsStore.get(ROW).length, 2)
  })
})

describe('a draft with a hole', () => {
  const e = (reps: number, d = true) => ({ weight: 60, reps, done: d })

  it('packConfirmed keeps every confirmed set in order at the front, and a clean row as it is', () => {
    const gapped = [e(8), null, e(6), e(5, false), e(4)]
    assert.deepEqual(packConfirmed(gapped), [e(8), e(6), e(4)])
    const clean = [e(8), e(7), null]
    assert.equal(packConfirmed(clean), clean)
  })

  it('is closed when the draft is read from the device, and its swipe record is forgotten', () => {
    store.set(
      'block-9::sets',
      JSON.stringify({
        [ROW]: [e(8), null, e(6), e(5)],
        [`${ROW}::swp`]: [null, null, e(6), e(5)],
        [`${ROW}::ctl`]: [e(8, false)],
      }),
    )
    setsStore.reset()
    setsStore.bind('block-9')
    assert.deepEqual(
      setsStore.get(ROW).map((x) => x?.reps),
      [8, 6, 5],
    )
    assert.deepEqual(setsStore.get(`${ROW}::swp`), [])
    assert.equal(setsStore.get(`${ROW}::ctl`).length, 1)
  })

  it('is numbered 1..n in the payload, never dropping a set', () => {
    const out = payloadSets([{ key: 'k', row: [e(8), null, e(6), e(5)] }])
    assert.deepEqual(
      out.map((s) => [s.set_index, s.reps]),
      [
        [1, 8],
        [2, 6],
        [3, 5],
      ],
    )
  })
})
