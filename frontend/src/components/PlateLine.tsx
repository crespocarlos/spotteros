import type { JSX } from 'preact'
import { PLATES_COPY } from '../constants/copy'
import { type PlateLoad, platesFor } from '../utils/plates'
import { displayWeight, type WeightUnit } from '../utils/units'

/** "25 + 15 kg", "Bar only", "Closest: 60 kg · per side: 20 kg". */
const plateText = (load: PlateLoad, unit: WeightUnit): string => {
  const bar = `${load.bar} ${unit}`
  if (load.kind === 'below_bar') return `${PLATES_COPY.belowBar} (${bar})`
  const plates = load.perSide.length > 0 ? `${load.perSide.join(' + ')} ${unit}` : null
  if (load.exact) {
    return plates
      ? `${PLATES_COPY.perSide}: ${plates} · bar ${bar}`
      : `${PLATES_COPY.barOnly} (${bar})`
  }
  const side = plates
    ? `${PLATES_COPY.perSide.toLowerCase()}: ${plates}`
    : PLATES_COPY.barOnly.toLowerCase()
  return `${PLATES_COPY.closest}: ${load.total} ${unit} · ${side}`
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
