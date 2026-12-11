import type { JSX } from 'preact'
import { useContext, useState } from 'preact/hooks'
import { WeightUnitContext } from '../hooks/useWeightUnit'
import * as weightUnit from '../i18n/en/weightUnit'
import { logger } from '../logger'
import { Field } from '../ui/Field'
import { Select } from '../ui/Select'
import { isWeightUnit } from '../utils/units'

/**
 * The weight unit of Settings (a lazy chunk): kilograms or pounds, saved on the server for the person, so every
 * device shows it. Weights are still stored in kilograms; this changes only what is shown and typed.
 */
export const WeightUnitField = (): JSX.Element => {
  const { unit, setUnit } = useContext(WeightUnitContext)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | undefined>(undefined)

  const change = async (next: string): Promise<void> => {
    if (!isWeightUnit(next) || next === unit) return
    setSaving(true)
    setError(undefined)
    let saved = false
    try {
      saved = await setUnit(next)
    } catch (e) {
      logger.warn('weight-unit', e)
    }
    setSaving(false)
    if (!saved) setError(weightUnit.saveFailed)
  }

  return (
    <Field
      id="weight-unit"
      label={weightUnit.label}
      hint={weightUnit.hint}
      error={error}
      errorRole="alert"
    >
      {(control) => (
        <Select
          {...control}
          value={unit}
          disabled={saving}
          onChange={(e) => void change(e.currentTarget.value)}
        >
          <option value="kg">{weightUnit.kg}</option>
          <option value="lb">{weightUnit.lb}</option>
        </Select>
      )}
    </Field>
  )
}
