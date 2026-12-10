import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { FOCUS_CLOSED, focusIndex, nextOpen } from './cardFocus.ts'

describe('focusIndex', () => {
  it('is the first exercise not done', () => {
    assert.equal(focusIndex([true, true, false, false], null), 2)
    assert.equal(focusIndex([false, false], null), 0)
  })
  it('is none when every exercise is done', () =>
    assert.equal(focusIndex([true, true], null), FOCUS_CLOSED))
  it('is the one the person chose, whatever its state', () => {
    assert.equal(focusIndex([false, false, false], 2), 2)
    assert.equal(focusIndex([true, false], 0), 0)
    assert.equal(focusIndex([false, false], FOCUS_CLOSED), FOCUS_CLOSED)
  })
})

describe('nextOpen', () => {
  it('is the next not done after the finished one', () => {
    assert.equal(nextOpen([true, false, false], 0), 1)
    assert.equal(nextOpen([false, true, false, false], 1), 2)
  })
  it('wraps round to an earlier exercise left undone', () =>
    assert.equal(nextOpen([false, true, true], 2), 0))
  it('is none when all are done', () => assert.equal(nextOpen([true, true, true], 1), FOCUS_CLOSED))
})
