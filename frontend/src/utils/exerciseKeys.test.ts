import assert from 'node:assert/strict'
import { test } from 'node:test'
import bank from '../../../data/exercises.json' with { type: 'json' }
import { exerciseKeys, normalizeName } from './exerciseKeys.ts'

test('an exercise with an id is keyed by it; the map is not even loaded', async () => {
  assert.deepEqual(await exerciseKeys([{ id: 'bench-press', name: 'Anything' }]), ['bench-press'])
})

test('a block saved before ids: the name, an alias or a legacy name resolves to the bank id', async () => {
  const withAlias = bank.find((e) => e.aliases.length > 0)
  assert.ok(withAlias)
  const first = bank[0]
  assert.ok(first)
  const alias = withAlias.aliases[0] ?? ''
  assert.deepEqual(
    await exerciseKeys([
      { name: first.name },
      { name: alias.toUpperCase() },
      { name: 'Flat Barbell Bench Press' },
    ]),
    [
      first.id,
      withAlias.id,
      bank.find((e) =>
        [e.name, ...e.aliases].some((n) => normalizeName(n) === 'flatbarbellbenchpress'),
      )?.id,
    ],
  )
})

test('an unknown name keeps a stable key of its own', async () => {
  assert.deepEqual(
    await exerciseKeys([{ name: 'My Odd Lift (v2)' }, { id: '', name: 'My Odd Lift (v2)' }]),
    ['myoddliftv2', 'myoddliftv2'],
  )
})
