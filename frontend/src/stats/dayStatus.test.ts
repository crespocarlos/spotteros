import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { dayStatusLine } from './dayStatus.ts'

const today = '2026-06-30'
const table: [string, string | null, number, { last: string; rest: string; warn: boolean }][] = [
  ['never done', null, 0, { last: 'Not done yet this block', rest: '', warn: false }],
  [
    'today',
    '2026-06-30',
    1,
    { last: 'Last done today', rest: ' · 1 time this block', warn: false },
  ],
  [
    'yesterday',
    '2026-06-29',
    3,
    { last: 'Last done yesterday', rest: ' · 3 times this block', warn: false },
  ],
  [
    '3 days',
    '2026-06-27',
    2,
    { last: 'Last done 3 days ago', rest: ' · 2 times this block', warn: false },
  ],
  [
    '13 days is not a warning',
    '2026-06-17',
    1,
    { last: 'Last done 13 days ago', rest: ' · 1 time this block', warn: false },
  ],
  [
    '14 days is',
    '2026-06-16',
    1,
    { last: 'Last done 2 weeks ago', rest: ' · 1 time this block', warn: true },
  ],
  [
    '15 days is',
    '2026-06-15',
    1,
    { last: 'Last done 2 weeks ago', rest: ' · 1 time this block', warn: true },
  ],
  [
    '8 weeks',
    '2026-05-05',
    4,
    { last: 'Last done 8 weeks ago', rest: ' · 4 times this block', warn: true },
  ],
  [
    'done before but not in this count',
    '2026-06-29',
    0,
    { last: 'Last done yesterday', rest: '', warn: false },
  ],
]
describe('dayStatusLine', () => {
  for (const [name, lastDone, timesThisBlock, want] of table) {
    it(name, () => assert.deepEqual(dayStatusLine({ lastDone, today, timesThisBlock }), want))
  }
})
