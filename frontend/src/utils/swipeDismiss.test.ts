import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { canStartDrag, dragOffset, type Release, releaseOutcome } from './swipeDismiss.ts'

describe('releaseOutcome', () => {
  // [dy, height, velocity px/ms, expected]
  const cases: [number, number, number, Release][] = [
    [0, 400, 0, 'spring'],
    [100, 400, 0, 'spring'], // 25 percent
    [139, 400, 0, 'spring'], // just under 35 percent
    [140, 400, 0, 'dismiss'], // exactly 35 percent
    [300, 400, 0, 'dismiss'],
    [20, 400, 0.5, 'dismiss'], // a short fast flick
    [20, 400, 0.49, 'spring'], // not fast enough
    [-80, 400, 2, 'spring'], // moving up never dismisses
    [50, 0, 3, 'spring'], // no height to measure
  ]
  for (const [dy, height, velocity, expected] of cases) {
    it(`dy ${dy} of ${height} at ${velocity} px/ms -> ${expected}`, () => {
      assert.equal(releaseOutcome({ dy, height, velocity }), expected)
    })
  }
})

describe('dragOffset', () => {
  it('follows down and stops at the resting place going up', () => {
    assert.equal(dragOffset(30), 30)
    assert.equal(dragOffset(-30), 0)
    assert.equal(dragOffset(0), 0)
  })
})

describe('canStartDrag', () => {
  it('starts on the handle and in regions that are not scrollable', () => {
    assert.equal(canStartDrag([]), true)
    assert.equal(canStartDrag([{ scrollable: false, scrollTop: 0 }]), true)
  })
  it('starts in a scrollable region only at its top', () => {
    assert.equal(canStartDrag([{ scrollable: true, scrollTop: 0 }]), true)
    assert.equal(canStartDrag([{ scrollable: true, scrollTop: 12 }]), false)
    assert.equal(
      canStartDrag([
        { scrollable: true, scrollTop: 0 },
        { scrollable: true, scrollTop: 1 },
      ]),
      false,
    )
  })
})
