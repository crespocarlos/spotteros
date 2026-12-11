import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { WEIGHT_MAX, weightStepper } from './setEntries.ts'
import { displayWeight, formatLoad, formatWeight, kgFrom } from './units.ts'

/** What the app does with a typed or stepped weight: store kilograms, then show it again. */
const roundTrip = (shown: number, unit: 'kg' | 'lb'): number =>
  displayWeight(kgFrom(shown, unit), unit)

describe('weight units', () => {
  it('converts at display and back, storing kilograms to 0.01', () => {
    const cases: [kg: number, unit: 'kg' | 'lb', shown: string][] = [
      [60, 'kg', '60 kg'],
      [57.5, 'kg', '57.5 kg'],
      [60, 'lb', '132.3 lb'],
      [100, 'lb', '220.5 lb'],
      [61.23, 'lb', '135 lb'],
      [0, 'lb', '0 lb'],
    ]
    for (const [kg, unit, shown] of cases) assert.equal(formatWeight(kg, unit), shown)
    assert.equal(kgFrom(135, 'lb'), 61.23)
    assert.equal(kgFrom(62.5, 'kg'), 62.5)
    assert.equal(formatLoad(1000, 'lb'), '2,205 lb')
    assert.equal(formatLoad(12400.4, 'kg'), '12,400 kg')
  })

  it('every weight typed to 0.1 lb, up to the 1000 kg cap, comes back as the same number', () => {
    const max = Math.round(displayWeight(WEIGHT_MAX, 'lb') * 10)
    const off: number[] = []
    for (let tenths = 0; tenths <= max; tenths += 1) {
      const lb = tenths / 10
      if (roundTrip(lb, 'lb') !== lb) off.push(lb)
    }
    assert.deepEqual(off, [])
  })

  it('the pound stepper walks the 5 lb marks, and each mark round-trips through kilograms', () => {
    const { step, max } = weightStepper('lb')
    let lb = 0
    for (let i = 0; i < 100; i += 1) {
      lb = step(lb, 1)
      assert.equal(lb, (i + 1) * 5)
      assert.equal(roundTrip(lb, 'lb'), lb)
    }
    assert.equal(step(132.3, 1), 135, 'a converted weight steps up to the next mark')
    assert.equal(step(132.3, -1), 130, 'and down to the one before')
    assert.equal(step(135, -1), 130)
    assert.equal(step(2.5, -1), 0)
    assert.equal(step(max, 1), max, 'stops at 1000 kg')
    assert.ok(kgFrom(max, 'lb') <= WEIGHT_MAX)
  })
})
