import * as onboarding from '../../i18n/en/onboarding'
import type { Experience, Goal, InjuryTag, Profile } from '../../types'
import type { FieldKey, FormState } from '../profileForm.ts'

export type FieldErrors = Partial<Record<FieldKey, string>>

export interface StepDef {
  id: 'about' | 'schedule' | 'equipment' | 'health'
  title: string
  fields: FieldKey[]
}

export const STEPS: StepDef[] = [
  { id: 'about', title: onboarding.stepAbout, fields: ['experience', 'goal'] },
  { id: 'schedule', title: onboarding.stepSchedule, fields: ['days', 'sessionMinutes'] },
  { id: 'equipment', title: onboarding.stepEquipment, fields: ['equipment', 'avoidEquipment'] },
  { id: 'health', title: onboarding.stepHealth, fields: ['injuries', 'notes'] },
]

// Order the fields appear on the page: the first one with an error gets the focus.
export const FIELD_ORDER: FieldKey[] = STEPS.flatMap((s) => s.fields)

export const FIELD_LABELS: Record<FieldKey, string> = onboarding.fieldLabels

// Which error a form value belongs to, so editing it can clear the error.
export const ERROR_KEY: Record<keyof FormState, FieldKey> = {
  experience: 'experience',
  goal: 'goal',
  daysMin: 'days',
  daysMax: 'days',
  sessionMinutes: 'sessionMinutes',
  equipment: 'equipment',
  avoidEquipment: 'avoidEquipment',
  injuries: 'injuries',
  injuryNote: 'notes',
  avoidNote: 'notes',
  favouritesNote: 'notes',
  remarks: 'notes',
}

export const stepOf = (key: FieldKey): number => STEPS.findIndex((s) => s.fields.includes(key))

/** What every step component receives. */
export interface StepProps {
  values: FormState
  errors: FieldErrors
  set: <K extends keyof FormState>(key: K, value: FormState[K]) => void
  update: (changes: Partial<FormState>, errorKey: FieldKey) => void
  setEquipment: (equipment: string[]) => void
  /** Validate one field now (it lost focus). */
  blur: (key: FieldKey) => void
}

const EXPERIENCES: Experience[] = ['beginner', 'intermediate', 'advanced']
export const EXPERIENCE_OPTIONS: { value: Experience; label: string; hint: string }[] =
  EXPERIENCES.map((value) => ({ value, ...onboarding.experience[value] }))

const GOAL_ORDER: Goal[] = [
  'powerbuilding',
  'hypertrophy',
  'strength',
  'fat_loss',
  'maintenance',
  'general_fitness',
]
export const GOALS: { value: Goal; label: string; hint: string }[] = GOAL_ORDER.map((value) => ({
  value,
  ...onboarding.goals[value],
}))

const MINUTES = [30, 45, 60, 75, 90, 120] as const
export const SESSION_LENGTHS = MINUTES.map((m) => ({
  value: String(m),
  label: onboarding.sessionLengths[m],
}))

const INJURIES: InjuryTag[] = [
  'shoulder',
  'elbow',
  'wrist',
  'lower-back',
  'knee',
  'hip',
  'neck',
  'other',
]
export const INJURY_OPTIONS: { value: InjuryTag; label: string }[] = INJURIES.map((value) => ({
  value,
  label: onboarding.injuries[value],
}))

export const MAX_NOTE = 500
export const MAX_DAYS = 7
export const DAY_OPTIONS = [1, 2, 3, 4, 5, 6, 7]

export const EMPTY: FormState = {
  experience: '',
  goal: '',
  daysMin: '',
  daysMax: '',
  sessionMinutes: '',
  equipment: [],
  avoidEquipment: [],
  injuries: [],
  injuryNote: '',
  avoidNote: '',
  favouritesNote: '',
  remarks: '',
}

export const fromProfile = (p: Profile): FormState => ({
  experience: p.experience ?? '',
  goal: p.goal ?? '',
  daysMin: p.days_min === null ? '' : String(p.days_min),
  daysMax: p.days_max === null ? '' : String(p.days_max),
  sessionMinutes: p.session_minutes === null ? '' : String(p.session_minutes),
  // An avoided item is one you own: loaded data that lists it only under "avoid" counts as owned.
  equipment: [...new Set([...(p.equipment ?? []), ...(p.avoid_equipment ?? [])])],
  avoidEquipment: p.avoid_equipment ?? [],
  injuries: p.injuries ?? [],
  injuryNote: p.injury_note ?? '',
  avoidNote: p.avoid_note ?? '',
  favouritesNote: p.favourites_note ?? '',
  remarks: p.remarks ?? '',
})

// Two forms are the same when every answer is, whatever the order of the choices.
export const normalised = (v: FormState): string =>
  JSON.stringify({
    ...v,
    equipment: [...v.equipment].sort(),
    avoidEquipment: [...v.avoidEquipment].sort(),
    injuries: [...v.injuries].sort(),
  })

// ---------- days per week: one number, and a flexible toggle ----------

/** Flexible means the coach may plan one more day than the minimum (`days_max` above `days_min`). */
export const isFlexible = (v: FormState): boolean =>
  v.daysMin !== '' && v.daysMax !== '' && Number(v.daysMax) > Number(v.daysMin)

type DaysChange = Pick<FormState, 'daysMin' | 'daysMax'>

/** Pick the number of days; a flexible range keeps its upper end unless it would drop below one more day. */
export const pickDays = (v: FormState, n: number): DaysChange => {
  const max = isFlexible(v) && n < MAX_DAYS ? Math.max(n + 1, Number(v.daysMax)) : n
  return { daysMin: String(n), daysMax: String(Math.min(max, MAX_DAYS)) }
}

export const toggleFlexible = (v: FormState): DaysChange => {
  const n = Number(v.daysMin)
  if (!n) return { daysMin: v.daysMin, daysMax: v.daysMax }
  return { daysMin: String(n), daysMax: String(isFlexible(v) ? n : Math.min(n + 1, MAX_DAYS)) }
}

// ---------- validation ----------

const charCount = (text: string): number => [...text].length

export const validateField = (key: FieldKey, v: FormState): string | undefined => {
  switch (key) {
    case 'experience':
      return v.experience ? undefined : onboarding.errorExperience
    case 'goal':
      return v.goal ? undefined : onboarding.errorGoal
    case 'days':
      if (!v.daysMin || !v.daysMax) return onboarding.errorDays
      return Number(v.daysMin) > Number(v.daysMax) ? onboarding.errorDaysOrder : undefined
    case 'sessionMinutes':
      return v.sessionMinutes ? undefined : onboarding.errorSessionMinutes
    case 'equipment':
      if (v.equipment.length === 0) return onboarding.errorEquipment
      // An item marked "never use" stays in `equipment`, so count only what can be used.
      return v.equipment.every((k) => v.avoidEquipment.includes(k))
        ? onboarding.errorEquipmentAllAvoided
        : undefined
    case 'notes':
      return [v.injuryNote, v.avoidNote, v.favouritesNote, v.remarks].some(
        (note) => charCount(note) > MAX_NOTE,
      )
        ? onboarding.errorNotesTooLong(MAX_NOTE)
        : undefined
    default:
      return undefined
  }
}

export const validateFields = (keys: FieldKey[], v: FormState): FieldErrors => {
  const errors: FieldErrors = {}
  for (const key of keys) {
    const message = validateField(key, v)
    if (message) errors[key] = message
  }
  return errors
}

// ---------- the saved draft ----------

export interface Draft {
  v: 1
  userId: string
  step: number
  values: FormState
}

const isStrings = (x: unknown): x is string[] =>
  Array.isArray(x) && x.every((s) => typeof s === 'string')

/** True for a draft of this person's, written by this version, with every answer the right shape. */
export const isDraftOf =
  (userId: string) =>
  (x: unknown): x is Draft => {
    if (typeof x !== 'object' || x === null) return false
    const d = x as Record<string, unknown>
    if (d.v !== 1 || d.userId !== userId || typeof d.step !== 'number') return false
    if (!Number.isInteger(d.step) || d.step < 0 || d.step >= STEPS.length) return false
    const v = d.values as Record<string, unknown> | null
    if (typeof v !== 'object' || v === null) return false
    const text = [
      'experience',
      'goal',
      'daysMin',
      'daysMax',
      'sessionMinutes',
      'injuryNote',
      'avoidNote',
      'favouritesNote',
      'remarks',
    ]
    return (
      text.every((k) => typeof v[k] === 'string') &&
      (['equipment', 'avoidEquipment', 'injuries'] as const).every((k) => isStrings(v[k])) &&
      (v.experience === '' || EXPERIENCE_OPTIONS.some((o) => o.value === v.experience)) &&
      (v.goal === '' || GOALS.some((o) => o.value === v.goal))
    )
  }
