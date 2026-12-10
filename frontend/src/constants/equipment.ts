export interface EquipmentItem {
  key: string
  label: string
  category: string
}

export const EQUIPMENT_LIST: EquipmentItem[] = [
  // Free Weights & Bars
  { key: 'dumbbells', label: 'Dumbbells', category: 'Free Weights & Bars' },
  { key: 'barbell', label: 'Barbell', category: 'Free Weights & Bars' },
  { key: 'ez_bar', label: 'W-Bar / EZ-Bar', category: 'Free Weights & Bars' },
  { key: 'kettlebells', label: 'Kettlebells', category: 'Free Weights & Bars' },
  {
    key: 'trap_bar',
    label: 'Trap Bar / Hex Bar',
    category: 'Free Weights & Bars',
  },
  { key: 'squat_rack', label: 'Squat Rack / Power Rack', category: 'Free Weights & Bars' },
  { key: 'landmine', label: 'Landmine Attachment', category: 'Free Weights & Bars' },
  // Machines
  { key: 'smith_machine', label: 'Smith Machine', category: 'Machines' },
  {
    key: 'leg_press',
    label: 'Horizontal Leg Press Machine',
    category: 'Machines',
  },
  {
    key: 'hack_squat_machine',
    label: 'Hack Squat Machine',
    category: 'Machines',
  },
  {
    key: 'leg_extension',
    label: 'Leg Extension Machine',
    category: 'Machines',
  },
  { key: 'leg_curl', label: 'Leg Curl Machine', category: 'Machines' },
  {
    key: 'seated_calf_raise',
    label: 'Seated Calf Raise Machine',
    category: 'Machines',
  },
  {
    key: 'standing_calf_raise',
    label: 'Standing Calf Raise Machine',
    category: 'Machines',
  },
  {
    key: 'adductor_abductor',
    label: 'Adductor / Abductor Machine',
    category: 'Machines',
  },
  {
    key: 'machine_shoulder_press',
    label: 'Machine Shoulder Press',
    category: 'Machines',
  },
  {
    key: 'pec_deck',
    label: 'Pec Deck / Chest Fly Machine',
    category: 'Machines',
  },
  {
    key: 'pulldown_machine',
    label: 'Articulated Pulldown Machine',
    category: 'Machines',
  },
  { key: 'machine_row', label: 'Machine Row', category: 'Machines' },
  { key: 't_bar_row', label: 'T-Bar Row (Plate-loaded)', category: 'Machines' },
  {
    key: 'cable_crossover',
    label: 'Cable Fly Machine / Crossover',
    category: 'Machines',
  },
  {
    key: 'assisted_pullup_dip',
    label: 'Assisted Pull-up & Dip Machine',
    category: 'Machines',
  },
  {
    key: 'glute_kickback',
    label: 'Glute Kickback Machine',
    category: 'Machines',
  },
  { key: 'chest_press_machine', label: 'Chest Press Machine', category: 'Machines' },
  { key: 'leg_press_45', label: '45° Leg Press Machine', category: 'Machines' },
  { key: 'hip_thrust_machine', label: 'Hip Thrust Machine', category: 'Machines' },
  { key: 'lateral_raise_machine', label: 'Lateral Raise Machine', category: 'Machines' },
  { key: 'ab_crunch_machine', label: 'Ab Crunch Machine', category: 'Machines' },
  { key: 'biceps_curl_machine', label: 'Biceps Curl Machine', category: 'Machines' },
  {
    key: 'triceps_extension_machine',
    label: 'Triceps Extension / Seated Dip Machine',
    category: 'Machines',
  },
  // Cable System
  {
    key: 'cable_system',
    label: 'Cable System (High & Low Pulley)',
    category: 'Cable System',
  },
  // Benches & Bodyweight
  {
    key: 'adjustable_bench',
    label: 'Adjustable Bench',
    category: 'Benches & Bodyweight',
  },
  {
    key: 'preacher_curl',
    label: 'Scott Bench / Preacher Curl',
    category: 'Benches & Bodyweight',
  },
  {
    key: 'back_extension_bench',
    label: 'Back Extension Bench (Roman Chair)',
    category: 'Benches & Bodyweight',
  },
  {
    key: 'pullup_dip_station',
    label: 'Pull-up / Dip Station',
    category: 'Benches & Bodyweight',
  },
  {
    key: 'floor_mat',
    label: 'Floor Space / Mat',
    category: 'Benches & Bodyweight',
  },
  { key: 'decline_bench', label: 'Decline Bench', category: 'Benches & Bodyweight' },
  { key: 'plyo_box', label: 'Plyo Box / Step Box', category: 'Benches & Bodyweight' },
  { key: 'ghd', label: 'Glute-Ham Developer (GHD)', category: 'Benches & Bodyweight' },
  {
    key: 'captains_chair',
    label: "Captain's Chair / Vertical Knee Raise",
    category: 'Benches & Bodyweight',
  },
  // Accessories
  { key: 'ab_wheel', label: 'Ab Wheel', category: 'Accessories' },
  {
    key: 'stability_ball',
    label: 'Stability Ball / Swiss Ball',
    category: 'Accessories',
  },
  { key: 'resistance_bands', label: 'Resistance Bands', category: 'Accessories' },
  { key: 'suspension_trainer', label: 'Suspension Trainer (TRX)', category: 'Accessories' },
  { key: 'sled', label: 'Weight Sled / Prowler', category: 'Accessories' },
  // Other
  {
    key: 'no_equipment',
    label: 'No Equipment / Bodyweight Only',
    category: 'Other',
  },
  // Cardio
  { key: 'treadmill', label: 'Treadmill', category: 'Cardio' },
  { key: 'stationary_bike', label: 'Stationary Bike', category: 'Cardio' },
  { key: 'rowing_machine', label: 'Rowing Machine', category: 'Cardio' },
  { key: 'elliptical', label: 'Elliptical', category: 'Cardio' },
] as const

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
