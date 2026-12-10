import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { blockLabel } from './blockLabel.ts'

describe('blockLabel', () => {
  const table: [string, string][] = [
    ['Workout 7', 'Block 7'],
    [' Workout 27 ', 'Block 27'],
    ['Workout', 'Workout'],
    ['Spring block', 'Spring block'],
    ['Workout 7 deload', 'Workout 7 deload'],
  ]
  for (const [title, want] of table)
    it(`${title} -> ${want}`, () => assert.equal(blockLabel(title), want))
})
