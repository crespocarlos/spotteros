// The plates per side of a barbell for a weight, in the person's unit: a standard bar (20 kg or 45 lb) and a
// gym's usual plates, filled greedily, heaviest first. Each set's plates are whole multiples of its smallest
// plate, so the greedy fill is the heaviest load at or under the weight; a weight between two loads shows the
// nearer one (the lighter on a tie) as "closest", never as the weight asked for. No custom bar or plates yet.
import { EQUIPMENT_LIST } from '../constants/equipment.ts'
import type { Exercise } from '../types.ts'
import type { WeightUnit } from './units.ts'

export type PlateLoad =
  /** The weight is under the bar alone. */
  | { kind: 'below_bar'; bar: number }
  | {
      kind: 'load'
      bar: number
      /** One side's plates, heaviest first; empty for the bar alone. */
      perSide: number[]
      /** The bar and both sides. */
      total: number
      /** `total` is the weight asked for; otherwise it is the closest load. */
      exact: boolean
    }

/** A standard Olympic bar. */
const BAR_WEIGHT: Record<WeightUnit, number> = { kg: 20, lb: 45 }

/** The plates of a usual gym, heaviest first. */
const PLATES: Record<WeightUnit, readonly number[]> = {
  kg: [25, 20, 15, 10, 5, 2.5, 1.25],
  lb: [45, 35, 25, 10, 5, 2.5],
}

/** Weights are worked in hundredths, so 1.25 and 2.5 add up without floating point drift. */
const SCALE = 100

/** How the coach joins an exercise's equipment labels into `machine` (`coach/run/schedule.ts`). */
const MACHINE_SEPARATOR = ' + '

const BARBELL_KEY = 'barbell'
/** A landmine loads one end of the bar: plates per side do not apply. */
const LANDMINE_KEY = 'landmine'

const labelOf = (key: string): string | undefined =>
  EQUIPMENT_LIST.find((item) => item.key === key)?.label

/** Greedy fill of `side` hundredths, heaviest plate first. */
const fill = (side: number, plates: readonly number[]): number[] => {
  const out: number[] = []
  let left = side
  for (const plate of plates) {
    while (plate <= left) {
      out.push(plate)
      left -= plate
    }
  }
  return out
}

const sum = (ns: readonly number[]): number => ns.reduce((a, b) => a + b, 0)

/**
 * The plates per side for `weight` (in `unit`) on a bar of `bar` (in `unit`): exact when it can be loaded,
 * else the closest load.
 */
export const platesFor = (
  weight: number,
  unit: WeightUnit,
  bar: number = BAR_WEIGHT[unit],
): PlateLoad => {
  const target = Math.round(weight * SCALE)
  const barScaled = Math.round(bar * SCALE)
  if (target < barScaled) return { kind: 'below_bar', bar }
  const plates = PLATES[unit].map((p) => Math.round(p * SCALE))
  const smallest = plates[plates.length - 1] ?? 1
  const under = sum(fill(Math.floor((target - barScaled) / 2), plates))
  const lower = barScaled + 2 * under
  const upper = lower + 2 * smallest
  const side = lower === target || target - lower <= upper - target ? under : under + smallest
  const perSide = fill(side, plates)
  const total = barScaled + 2 * sum(perSide)
  return {
    kind: 'load',
    bar,
    perSide: perSide.map((p) => p / SCALE),
    total: total / SCALE,
    exact: total === target,
  }
}

/**
 * A barbell exercise: the bank's equipment, as the coach wrote its labels on the exercise (`machine`), holds the
 * barbell and no landmine. The labels are the equipment list's (`data/equipment.json` with the deployment's
 * overlay). A block saved before the coach wrote `machine` has none: no plates are shown.
 */
export const isBarbell = (exercise: Pick<Exercise, 'machine'>): boolean => {
  const parts = exercise.machine?.split(MACHINE_SEPARATOR) ?? []
  const barbell = labelOf(BARBELL_KEY)
  const landmine = labelOf(LANDMINE_KEY)
  return barbell !== undefined && parts.includes(barbell) && !parts.some((p) => p === landmine)
}
