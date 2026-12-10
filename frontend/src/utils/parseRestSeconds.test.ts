import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { parseRestSeconds } from './parseRestSeconds.ts'

describe('parseRestSeconds', () => {
  const cases: [string, number | null][] = [
    ['2m', 120],
    ['90s', 90],
    ['1m30', 90],
    ['1m30s', 90],
    ['1m 30s', 90],
    ['90', 90],
    ['1:30', 90],
    ['0:45', 45],
    [' 2M ', 120],
    ['45 sec', 45],
    ['2 min', 120],
    ['', null],
    ['rest', null],
    ['1.5m', null],
    ['m', null],
    ['-30', null],
  ]
  for (const [input, expected] of cases) {
    it(`${JSON.stringify(input)} -> ${expected}`, () => {
      assert.equal(parseRestSeconds(input), expected)
    })
  }
})
