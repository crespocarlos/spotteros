import type { JSX } from 'preact'
import * as session from '../i18n/en/session'
import { type PlateLoad, platesFor } from '../utils/plates'
import { displayWeight, type WeightUnit } from '../utils/units'

/** "25 + 15 kg", "Bar only", "Closest: 60 kg · per side: 20 kg". */
const plateText = (load: PlateLoad, unit: WeightUnit): string => {
  const bar = `${load.bar} ${unit}`
  if (load.kind === 'below_bar') return session.platesBelowBar(bar)
  const plates = load.perSide.length > 0 ? `${load.perSide.join(' + ')} ${unit}` : null
  if (load.exact) return plates ? session.platesExact(plates, bar) : session.platesBarOnly(bar)
  const total = `${load.total} ${unit}`
  return plates ? session.platesClosest(total, plates) : session.platesClosestBar(total)
}

/**
 * The plates per side for the weight on the steppers, in the person's unit, under them in the set editor of a
 * barbell exercise (`isBarbell`). A weight the plates cannot make shows the closest load, never the weight.
 */
export const PlateLine = ({
  weightKg,
  unit,
}: {
  weightKg: number
  unit: WeightUnit
}): JSX.Element => (
  <p data-plates class="text-caption text-text-secondary">
    {plateText(platesFor(displayWeight(weightKg, unit), unit), unit)}
  </p>
)
