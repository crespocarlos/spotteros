import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { canStartSwipe, EDGE_DEAD_ZONE_PX, swipeOffset, swipeOutcome } from './swipeRow.ts'

describe('canStartSwipe', () => {
  const cases: [number, boolean][] = [
    [0, false],
    [EDGE_DEAD_ZONE_PX - 1, false],
    [EDGE_DEAD_ZONE_PX, true],
    [200, true],
    [390 - EDGE_DEAD_ZONE_PX, true],
    [390 - EDGE_DEAD_ZONE_PX + 1, false],
    [390, false],
  ]
  for (const [x, want] of cases) {
    it(`starts at ${x} px of 390: ${want}`, () => assert.equal(canStartSwipe(x, 390), want))
  }
})

describe('swipeOutcome', () => {
  const width = 300
  const table: [string, { dx: number; velocity: number; checked: boolean }, string][] = [
    ['right to left past 35 percent marks done', { dx: -106, velocity: 0, checked: false }, 'done'],
    ['exactly 35 percent marks done', { dx: -105, velocity: 0, checked: false }, 'done'],
    ['below 35 percent springs back', { dx: -104, velocity: 0, checked: false }, 'spring'],
    ['a fast short flick marks done', { dx: -40, velocity: -0.8, checked: false }, 'done'],
    [
      'a flick with almost no travel springs back',
      { dx: -10, velocity: -2, checked: false },
      'spring',
    ],
    ['a slow short drag springs back', { dx: -60, velocity: -0.1, checked: false }, 'spring'],
    [
      'a flick against the drag does not count',
      { dx: -40, velocity: 0.9, checked: false },
      'spring',
    ],
    ['left to right on a done row undoes it', { dx: 120, velocity: 0, checked: true }, 'undo'],
    ['a flick right undoes', { dx: 40, velocity: 0.7, checked: true }, 'undo'],
    [
      'left to right on a row still to do does nothing',
      { dx: 200, velocity: 1, checked: false },
      'spring',
    ],
    [
      'right to left on a done row does nothing',
      { dx: -200, velocity: -1, checked: true },
      'spring',
    ],
    ['no travel springs back', { dx: 0, velocity: 0, checked: false }, 'spring'],
  ]
  for (const [name, input, want] of table) {
    it(name, () => assert.equal(swipeOutcome({ ...input, width }), want))
  }

  it('a zero-width row never commits', () => {
    assert.equal(swipeOutcome({ dx: -50, velocity: -1, width: 0, checked: false }), 'spring')
  })
})

describe('swipeOffset', () => {
  it('follows only the direction that does something and stays inside the row', () => {
    assert.equal(swipeOffset(-80, 300, false), -80)
    assert.equal(swipeOffset(80, 300, false), 0)
    assert.equal(swipeOffset(80, 300, true), 80)
    assert.equal(swipeOffset(-80, 300, true), 0)
    assert.equal(swipeOffset(-900, 300, false), -300)
  })
})
