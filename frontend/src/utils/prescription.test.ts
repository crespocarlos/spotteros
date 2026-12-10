import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import {
  estimateMinutes,
  parsePrescription,
  prescriptionLabel,
  prescriptionNote,
  prescriptionSpoken,
  restLabel,
} from './prescription.ts'

// Every distinct shape found in the app's data: `formatPrescription` in coach/run/schedule.ts
// ("S / R" and "S / A to B") and the strings in a backfilled history (`backfill:blocks --dir`).
const table: [string, ReturnType<typeof parsePrescription>, string][] = [
  ['4 / 8', { sets: 4, reps: 8 }, '4 × 8'],
  ['3 / 15', { sets: 3, reps: 15 }, '3 × 15'],
  ['5 / 12', { sets: 5, reps: 12 }, '5 × 12'],
  ['3 / 5', { sets: 3, reps: 5 }, '3 × 5'],
  ['5 / 6 to 8', { sets: 5, repsMin: 6, repsMax: 8 }, '5 × 6–8'],
  ['4 / 8 to 10', { sets: 4, repsMin: 8, repsMax: 10 }, '4 × 8–10'],
  ['4 / 10 to 12', { sets: 4, repsMin: 10, repsMax: 12 }, '4 × 10–12'],
  ['3 / 12 back and forth', { sets: 3, reps: 12, note: 'back and forth' }, '3 × 12'],
  ['3 / 10 back and forth', { sets: 3, reps: 10, note: 'back and forth' }, '3 × 10'],
  // The old shape read this as 20 reps ("3 × 20", "3 sets of 20 reps"); it is a duration.
  [
    '3 / 20 seconds each side',
    { sets: 3, reps: 20, unit: 'seconds', note: 'each side' },
    '3 × 20 s',
  ],
  ['3 / 30 sec', { sets: 3, reps: 30, unit: 'seconds' }, '3 × 30 s'],
  ['2 / 45 s hold', { sets: 2, reps: 45, unit: 'seconds', note: 'hold' }, '2 × 45 s'],
  ['3 / 1 min', { sets: 3, reps: 1, unit: 'minutes' }, '3 × 1 min'],
  ['2 / 2 minutes each leg', { sets: 2, reps: 2, unit: 'minutes', note: 'each leg' }, '2 × 2 min'],
  ['3 / 30 to 45 seconds', { sets: 3, repsMin: 30, repsMax: 45, unit: 'seconds' }, '3 × 30–45 s'],
  // Words that only start with a unit letter stay free text.
  ['3 / 12 side to side', { sets: 3, reps: 12, note: 'side to side' }, '3 × 12'],
  ['3 / 10 minutes_x', { sets: 3, reps: 10, note: 'minutes_x' }, '3 × 10'],
  // Tolerated variants.
  ['  4/8  ', { sets: 4, reps: 8 }, '4 × 8'],
  ['4 x 10', { sets: 4, reps: 10 }, '4 × 10'],
  ['4 × 6-8', { sets: 4, repsMin: 6, repsMax: 8 }, '4 × 6–8'],
  ['4 / 8 to 8', { sets: 4, reps: 8 }, '4 × 8'],
  ['3 / AMRAP', { sets: 3, note: 'AMRAP' }, '3 sets'],
]

describe('parsePrescription', () => {
  for (const [text, want, label] of table) {
    it(`"${text}"`, () => {
      assert.deepEqual(parsePrescription(text), want)
      assert.equal(prescriptionLabel(text), label)
    })
  }

  for (const text of ['', 'to failure', '30 minutes', '3 /', '0 / 8', 'Hold 30 s', '3']) {
    it(`does not parse "${text}" and shows it as written`, () => {
      assert.equal(parsePrescription(text), null)
      assert.equal(prescriptionLabel(text), text)
      assert.equal(prescriptionSpoken(text), '')
      assert.equal(prescriptionNote(text), null)
    })
  }

  it('splits the free text into a note', () => {
    assert.equal(prescriptionNote('3 / 12 back and forth'), 'back and forth')
    assert.equal(prescriptionNote('4 / 8'), null)
  })

  it('says it in words for a screen reader', () => {
    assert.equal(prescriptionSpoken('5 / 6 to 8'), '5 sets of 6 to 8 reps')
    assert.equal(prescriptionSpoken('3 / 15'), '3 sets of 15 reps')
    assert.equal(prescriptionSpoken('1 / 1'), '1 set of 1 rep')
    assert.equal(prescriptionSpoken('3 / 20 seconds each side'), '3 sets of 20 seconds')
    assert.equal(prescriptionSpoken('3 / 1 min'), '3 sets of 1 minute')
    assert.equal(prescriptionSpoken('3 / 30 to 45 s'), '3 sets of 30 to 45 seconds')
    assert.equal(prescriptionNote('3 / 20 seconds each side'), 'each side')
  })
})

describe('restLabel', () => {
  const cases: [string, string][] = [
    ['90s', '90 s'],
    ['20s', '20 s'],
    ['60s', '60 s'],
    ['120s', '2 min'],
    ['2m', '2 min'],
    ['1m30', '90 s'],
    ['2m30', '2 min 30 s'],
    ['about a minute', 'about a minute'],
  ]
  for (const [rest, want] of cases)
    it(`${rest} -> ${want}`, () => assert.equal(restLabel(rest), want))
})

describe('estimateMinutes', () => {
  it('uses the coach budget per exercise and rounds up to 5 minutes', () => {
    // 3 x (40 + 90) + 60 = 450 s per exercise; four of them are 1800 s = 30 min.
    const four = Array.from({ length: 4 }, () => ({ prescription: '3 / 8', rest: '90s' }))
    assert.equal(estimateMinutes(four), 30)
    // Five exercises are 2250 s = 37.5 min, shown as 40.
    assert.equal(estimateMinutes([...four, { prescription: '3 / 8', rest: '90s' }]), 40)
  })

  it('counts an unreadable prescription as 3 sets and an unreadable rest as 60 s', () => {
    // 3 x (40 + 60) + 60 = 360 s = 6 min, shown as 10.
    assert.equal(estimateMinutes([{ prescription: 'to failure', rest: 'short' }]), 10)
  })

  it('is never under 5 minutes', () => assert.equal(estimateMinutes([]), 5))
})
