// Enriching a live legacy schedule (coach/run/enrich.ts) writes `id` on exercises the app used to key by
// name. Every set key, `last_sets` line and Progress grouping hangs off those keys, so the keys the app
// computes must not change: the enriched exercises key exactly as the legacy ones did.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { before, test } from 'node:test'
import { loadBank } from '../../../coach/bank.ts'
import { parseLegacyBlocks } from '../../../coach/fixtures/legacy/parse.ts'
import { contentSlots, enrichSchedule } from '../../../coach/run/enrich.ts'
import { loadEquipmentLabels } from '../../../coach/run/schedule.ts'
import type { Profile } from '../../../coach/types.ts'
import legacyNames from '../../../scripts/exercises/legacy-names.json' with { type: 'json' }
import { exerciseKeys, exerciseKeysNow, type KeyedExercise } from './exerciseKeys.ts'

const bank = loadBank()
const profile: Profile = {
  experience: 'intermediate',
  goal: 'powerbuilding',
  days_min: 3,
  days_max: 3,
  session_minutes: 60,
  equipment: ['dumbbells', 'barbell', 'adjustable_bench', 'cable_system', 'machine_row'],
  avoid_equipment: [],
  injuries: [],
}

type Content = {
  title: string
  from_date: string
  to_date: string
  days: { title: string; exercises: KeyedExercise[] }[]
}

const enrich = (content: Content): Content => {
  const out = enrichSchedule({
    content,
    blockId: 1,
    phase: 'volume',
    slots: contentSlots(content, bank),
    bank,
    context: { profile, history: [], dropCandidates: new Set(), stableMains: false },
    equipmentLabels: loadEquipmentLabels(),
  })
  assert.ok(out, 'a legacy schedule is enriched')
  return out as unknown as Content
}

const keysOf = (content: Content): (string[] | null)[] =>
  content.days.map((d) => exerciseKeysNow(d.exercises))

before(async () => {
  // Load the generated map, so `exerciseKeysNow` answers for exercises without an id.
  await exerciseKeys([{ name: 'load the map' }])
})

test('the frozen legacy Workout 27 keys the same before and after enrichment', () => {
  const [block] = parseLegacyBlocks(
    readFileSync(
      new URL('../../../coach/fixtures/legacy/frozen/current_schedule.md', import.meta.url),
      'utf8',
    ),
  )
  assert.ok(block)
  const legacy: Content = {
    title: `Workout ${block.number}`,
    from_date: block.fromDate,
    to_date: block.toDate,
    days: block.days.map((d) => ({
      title: d.title,
      exercises: [...d.exercises.map((e) => ({ name: e.name })), { name: 'A Name No Bank Knows' }],
    })),
  }
  const enriched = enrich(legacy)
  assert.ok(
    enriched.days.every((d) => d.exercises.some((e) => e.id)),
    'ids were written',
  )
  assert.deepEqual(keysOf(enriched), keysOf(legacy))
  assert.ok(keysOf(legacy).every((keys) => keys !== null))
})

test('every legacy name and every bank alias keys the same before and after enrichment', () => {
  // A legacy block (saved before ids) predates every translation: its names are the template's English ones, which
  // the generated map knows. The enrichment reads the deployment's bank, whose translation keeps them as aliases.
  const template = loadBank(null)
  const names = [
    ...legacyNames,
    ...template.flatMap((e) => e.aliases),
    ...template.map((e) => e.name),
  ]
  assert.ok(names.length > 100)
  const legacy: Content = {
    title: 'Workout 3',
    from_date: '2026-01-01',
    to_date: '2026-01-28',
    days: names.map((name) => ({ title: name, exercises: [{ name }] })),
  }
  const enriched = enrich(legacy)
  const before = keysOf(legacy)
  const after = keysOf(enriched)
  names.forEach((name, i) => {
    assert.deepEqual(after[i], before[i], name)
  })
  assert.ok(
    enriched.days.every((d) => d.exercises.every((e) => typeof e.id === 'string')),
    'every bank name, alias and legacy name resolves',
  )
})
