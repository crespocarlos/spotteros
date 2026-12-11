import list from '../../../data/equipment.json' with { type: 'json' }

export interface EquipmentItem {
  key: string
  label: string
  category: string
}

// The template's list. The build serves the deployment's merged list (with `instance/equipment.json` applied) in place
// of this file (the `instance-equipment` plugin in vite.config.ts); the node:test suites, which run without Vite, read
// the template's file. Groups appear in the order of their first item.
export const EQUIPMENT_LIST: EquipmentItem[] = list

export interface EquipmentPreset {
  key: string
  label: string
  keys: string[]
}

const keysIn = (wanted: string[]): string[] =>
  EQUIPMENT_LIST.filter((item) => wanted.includes(item.key)).map((item) => item.key)

// One-tap starting points for the equipment checklist. Built from EQUIPMENT_LIST so a key that
// no longer exists drops out instead of being sent to the server.
export const EQUIPMENT_PRESETS: EquipmentPreset[] = [
  {
    key: 'commercial_gym',
    label: 'Commercial gym',
    keys: EQUIPMENT_LIST.filter(
      (item) => item.category !== 'Cardio' && item.key !== 'no_equipment',
    ).map((item) => item.key),
  },
  {
    key: 'home_dumbbells',
    label: 'Home: dumbbells + bench',
    keys: keysIn(['dumbbells', 'adjustable_bench', 'floor_mat']),
  },
  {
    key: 'bodyweight',
    label: 'Bodyweight only',
    keys: keysIn(['floor_mat', 'no_equipment']),
  },
]
