import type { Experience, Goal, InjuryTag } from '../types'

// The profile form's data rules, apart from the JSX so a test can read them (lib/profile/form-contract.test.ts).

export interface FormState {
  experience: Experience | ''
  goal: Goal | ''
  daysMin: string
  daysMax: string
  sessionMinutes: string
  equipment: string[]
  avoidEquipment: string[]
  injuries: InjuryTag[]
  injuryNote: string
  avoidNote: string
  favouritesNote: string
  remarks: string
}

export type FieldKey =
  | 'experience'
  | 'goal'
  | 'days'
  | 'sessionMinutes'
  | 'equipment'
  | 'avoidEquipment'
  | 'injuries'
  | 'notes'

// Server field names that the form shows under a different key.
export const SERVER_FIELD_TO_KEY: Record<string, FieldKey> = {
  experience: 'experience',
  goal: 'goal',
  days_min: 'days',
  days_max: 'days',
  session_minutes: 'sessionMinutes',
  equipment: 'equipment',
  profile: 'notes',
  avoid_equipment: 'avoidEquipment',
  injuries: 'injuries',
  injury_note: 'notes',
  avoid_note: 'notes',
  favourites_note: 'notes',
  remarks: 'notes',
}

/** The body `save_profile` receives; its keys must match the fixture in `db/tests/fixtures/profile-cases.json`. */
export const toProfile = (v: FormState) => ({
  experience: v.experience,
  goal: v.goal,
  days_min: Number(v.daysMin),
  days_max: Number(v.daysMax),
  session_minutes: Number(v.sessionMinutes),
  equipment: v.equipment,
  avoid_equipment: v.avoidEquipment,
  injuries: v.injuries,
  injury_note: v.injuryNote,
  avoid_note: v.avoidNote,
  favourites_note: v.favouritesNote,
  remarks: v.remarks,
})
