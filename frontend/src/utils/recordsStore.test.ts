import assert from 'node:assert/strict'
import test from 'node:test'
import { recordsStore } from './recordsStore.ts'

test('the bests belong to one workout and go when it ends or the person signs out', () => {
  recordsStore.put('w1', { bench: 75, row: null })
  assert.equal(recordsStore.get('w1', 'bench'), 75)
  assert.equal(recordsStore.get('w2', 'bench'), undefined, 'another workout reads nothing')
  recordsStore.clear('w2')
  assert.equal(recordsStore.get('w1', 'bench'), 75, 'ending another workout keeps them')
  recordsStore.clear('w1')
  assert.equal(recordsStore.get('w1', 'bench'), undefined)

  recordsStore.put('w1', { bench: 75 })
  recordsStore.put('w2', { squat: 120 })
  assert.equal(recordsStore.get('w1', 'bench'), undefined, 'a new workout replaces them')
  recordsStore.clear()
  assert.equal(recordsStore.get('w2', 'squat'), undefined, 'sign-out clears everything')
})
