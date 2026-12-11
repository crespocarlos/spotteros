// The weight unit a person reads and types in. Storage is always kilograms (`weight_kg`, 0.01 kg steps), and so
// are the coach and every statistic: this module converts only at display, and converts a typed weight back.
// A weight shown in pounds is rounded to 0.1 lb: 0.01 kg is 0.022 lb, so any weight typed to 0.1 lb comes back
// as the same number after it is stored in kilograms.

import * as common from '../i18n/en/common.ts'
import { formatNumber } from '../i18n/format.ts'

export type WeightUnit = 'kg' | 'lb'

const LB_PER_KG = 2.2046226218

/**
 * The smallest load step in each unit, and the plate marks a weight rounds to: 2.5 kg, or 5 lb (the
 * smallest common pair of plates). The equipment list has no step of its own, so every exercise uses these.
 */
export const PLATE_STEP: Record<WeightUnit, number> = { kg: 2.5, lb: 5 }

/** A product that floating point lands a hair under a mark (134.99999...) still counts as the mark. */
const EPSILON = 1e-9

const roundTo = (n: number, places: number): number => {
  const f = 10 ** places
  return Math.round(n * f) / f
}

export const isWeightUnit = (v: unknown): v is WeightUnit => v === 'kg' || v === 'lb'

/** A stored weight in the person's unit: kilograms as stored (0.01), pounds to 0.1. */
export const displayWeight = (kg: number, unit: WeightUnit): number =>
  unit === 'kg' ? roundTo(kg, 2) : roundTo(kg * LB_PER_KG, 1)

/** A weight typed in the person's unit, in kilograms as stored (0.01). */
export const kgFrom = (value: number, unit: WeightUnit): number =>
  roundTo(unit === 'kg' ? value : value / LB_PER_KG, 2)

/** A weight in the person's unit rounded down to a plate mark: 56.25 kg is 55, 121.3 lb is 120. */
export const floorToPlate = (value: number, unit: WeightUnit): number =>
  Math.floor(value / PLATE_STEP[unit] + EPSILON) * PLATE_STEP[unit]

/** "60 kg", "132.3 lb". */
export const formatWeight = (kg: number, unit: WeightUnit): string =>
  `${formatNumber(displayWeight(kg, unit))} ${unit}`

/** A large total in the person's unit, whole: the bar of a chart and its sentence both use it. */
export const displayLoad = (kg: number, unit: WeightUnit): number =>
  Math.round(unit === 'kg' ? kg : kg * LB_PER_KG)

/** A large total, whole and grouped: "12,400 kg", "27,337 lb". */
export const formatLoad = (kg: number, unit: WeightUnit): string =>
  `${formatNumber(displayLoad(kg, unit))} ${unit}`

/** "kilograms" or "pounds", for a screen reader and a chart summary. */
export const unitName = (unit: WeightUnit): string => common.unitNames[unit]
