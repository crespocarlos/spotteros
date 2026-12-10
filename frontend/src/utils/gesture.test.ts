import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { DRAG_SLOP_PX, DRAG_START_PX, releaseVelocity } from './gesture.ts'

describe('releaseVelocity', () => {
  it('measures the last 100 ms only', () => {
    const samples = [
      { pos: 0, t: 0 },
      { pos: 10, t: 400 },
      { pos: 60, t: 450 },
      { pos: 110, t: 500 },
    ]
    assert.equal(releaseVelocity(samples), 1)
  })
  it('is 0 with one sample or none within the window', () => {
    assert.equal(releaseVelocity([]), 0)
    assert.equal(releaseVelocity([{ pos: 5, t: 5 }]), 0)
  })
})

describe('drag slop', () => {
  it('captures the pointer only well after the element starts to follow the finger', () => {
    assert.ok(DRAG_START_PX < DRAG_SLOP_PX)
    // A tap that drifts 5 px is below the capture threshold.
    assert.ok(5 < DRAG_SLOP_PX)
  })
})
