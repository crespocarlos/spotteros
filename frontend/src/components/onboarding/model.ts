import type { Experience, Goal, InjuryTag, Profile } from '../../types'
import type { FieldKey, FormState } from '../profileForm.ts'

export type FieldErrors = Partial<Record<FieldKey, string>>

export interface StepDef {
  id: 'about' | 'schedule' | 'equipment' | 'health'
  title: string
  fields: FieldKey[]
}

export const STEPS: StepDef[] = [
  { id: 'about', title: 'About you', fields: ['experience', 'goal'] },
  { id: 'schedule', title: 'Schedule', fields: ['days', 'sessionMinutes'] },
  { id: 'equipment', title: 'Equipment', fields: ['equipment', 'avoidEquipment'] },
  { id: 'health', title: 'Health and notes', fields: ['injuries', 'notes'] },
]

// Order the fields appear on the page: the first one with an error gets the focus.
export const FIELD_ORDER: FieldKey[] = STEPS.flatMap((s) => s.fields)

export const FIELD_LABELS: Record<FieldKey, string> = {
  experience: 'experience',
  goal: 'goal',
  days: 'days per week',
  sessionMinutes: 'workout length',
  equipment: 'equipment',
  avoidEquipment: 'equipment to avoid',
  injuries: 'injuries',
  notes: 'notes',
}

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

export const EXPERIENCE_OPTIONS: { value: Experience; label: string; hint: string }[] = [
  { value: 'beginner', label: 'Beginner', hint: 'New to lifting, or back after a long break' },
  { value: 'intermediate', label: 'Intermediate', hint: 'Training regularly for a year or more' },
  { value: 'advanced', label: 'Advanced', hint: 'Several years of structured training' },
]

export const GOALS: { value: Goal; label: string; hint: string }[] = [
  {
    value: 'powerbuilding',
    label: 'Strength and size',
    hint: 'Heavy lifts plus muscle-building work, together',
  },
  { value: 'hypertrophy', label: 'Build muscle', hint: 'More reps and volume to grow muscle size' },
  {
    value: 'strength',
    label: 'Get stronger',
    hint: 'Heavier weights and fewer reps on the big lifts',
  },
  { value: 'fat_loss', label: 'Lean out', hint: 'Keep your muscle while you lose fat' },
  {
    value: 'maintenance',
    label: 'Maintain',
    hint: 'Hold on to the fitness you have, with less time',
  },
  {
    value: 'general_fitness',
    label: 'General fitness',
    hint: 'A balanced mix to feel fitter and healthier',
  },
]

export const SESSION_LENGTHS = [
  { value: '30', label: 'Up to 30 minutes' },
  { value: '45', label: 'Up to 45 minutes' },
  { value: '60', label: 'Up to 1 hour' },
  { value: '75', label: 'Up to 1h 15 min' },
  { value: '90', label: 'Up to 1h 30 min' },
  { value: '120', label: 'Up to 2 hours' },
]

export const INJURY_OPTIONS: { value: InjuryTag; label: string }[] = [
  { value: 'shoulder', label: 'Shoulder' },
  { value: 'elbow', label: 'Elbow' },
  { value: 'wrist', label: 'Wrist' },
  { value: 'lower-back', label: 'Lower back' },
  { value: 'knee', label: 'Knee' },
  { value: 'hip', label: 'Hip' },
  { value: 'neck', label: 'Neck' },
  { value: 'other', label: 'Other' },
]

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

const EQUIPMENT_ALL_AVOIDED = 'Keep at least one piece of equipment you are happy to use.'

const charCount = (text: string): number => [...text].length

export const validateField = (key: FieldKey, v: FormState): string | undefined => {
  switch (key) {
    case 'experience':
      return v.experience ? undefined : 'Pick your experience level.'
    case 'goal':
      return v.goal ? undefined : 'Pick a goal.'
    case 'days':
      if (!v.daysMin || !v.daysMax) return 'Choose how many days a week you can train.'
      return Number(v.daysMin) > Number(v.daysMax)
        ? 'The first number cannot be higher.'
        : undefined
    case 'sessionMinutes':
      return v.sessionMinutes ? undefined : 'Choose a workout length.'
    case 'equipment':
      if (v.equipment.length === 0) return 'Pick at least one piece of equipment.'
      // An item marked "never use" stays in `equipment`, so count only what can be used.
      return v.equipment.every((k) => v.avoidEquipment.includes(k))
        ? EQUIPMENT_ALL_AVOIDED
        : undefined
    case 'notes':
      return [v.injuryNote, v.avoidNote, v.favouritesNote, v.remarks].some(
        (note) => charCount(note) > MAX_NOTE,
      )
        ? `Notes can be up to ${MAX_NOTE} characters.`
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
