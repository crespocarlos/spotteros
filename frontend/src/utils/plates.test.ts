import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { isBarbell, type PlateLoad, platesFor } from './plates.ts'
import type { WeightUnit } from './units.ts'

describe('platesFor', () => {
  const cases: { name: string; weight: number; unit: WeightUnit; want: PlateLoad }[] = [
    {
      name: 'kg, exact',
      weight: 100,
      unit: 'kg',
      want: { kind: 'load', bar: 20, perSide: [25, 15], total: 100, exact: true },
    },
    {
      name: 'kg, exact with the small plates',
      weight: 62.5,
      unit: 'kg',
      want: { kind: 'load', bar: 20, perSide: [20, 1.25], total: 62.5, exact: true },
    },
    {
      name: 'the bar alone',
      weight: 20,
      unit: 'kg',
      want: { kind: 'load', bar: 20, perSide: [], total: 20, exact: true },
    },
    {
      name: 'kg, not loadable: the nearer load',
      weight: 61,
      unit: 'kg',
      want: { kind: 'load', bar: 20, perSide: [20], total: 60, exact: false },
    },
    {
      name: 'kg, not loadable: the heavier load when it is nearer',
      weight: 102,
      unit: 'kg',
      want: { kind: 'load', bar: 20, perSide: [25, 15, 1.25], total: 102.5, exact: false },
    },
    { name: 'below the bar', weight: 15, unit: 'kg', want: { kind: 'below_bar', bar: 20 } },
    {
      name: 'lb, exact',
      weight: 225,
      unit: 'lb',
      want: { kind: 'load', bar: 45, perSide: [45, 45], total: 225, exact: true },
    },
    {
      name: 'lb, not loadable (60 kg shown as 132.3 lb)',
      weight: 132.3,
      unit: 'lb',
      want: { kind: 'load', bar: 45, perSide: [35, 5, 2.5], total: 130, exact: false },
    },
    { name: 'lb, below the bar', weight: 40, unit: 'lb', want: { kind: 'below_bar', bar: 45 } },
  ]
  for (const c of cases) {
    it(c.name, () => assert.deepEqual(platesFor(c.weight, c.unit), c.want))
  }
})

describe('isBarbell', () => {
  const cases: { machine: string | undefined; want: boolean }[] = [
    { machine: 'Barbell + Squat Rack / Power Rack', want: true },
    { machine: 'Barbell', want: true },
    { machine: 'Barbell + Landmine Attachment', want: false },
    { machine: 'Trap Bar / Hex Bar', want: false },
    { machine: 'Dumbbells', want: false },
    { machine: undefined, want: false },
  ]
  for (const c of cases) {
    it(`${c.machine ?? 'no equipment'}: ${c.want}`, () =>
      assert.equal(isBarbell(c.machine === undefined ? {} : { machine: c.machine }), c.want))
  }
})
