import assert from 'node:assert/strict'
import { test } from 'node:test'
import { GUIDANCE_SCHEMA, isGuidanceCache, parseGuidance } from './guidanceGuard.ts'

const full = {
  status: 'draft',
  needs_review: true,
  summary: 'A press.',
  setup: ['Sit.'],
  steps: ['Press.'],
  mistakes: ['Bounce.'],
  breathing: 'Out.',
  safety: 'Stop if you feel sharp pain.',
  find_it: 'The bench.',
  search_terms: ['bench'],
  alternatives: [{ id: 'push-up', name: 'Push-up' }],
  videos: [],
}

test('parseGuidance keeps needs_review, reviewed_by and reviewed_at, and the alternatives as id and name', () => {
  const g = parseGuidance({
    ...full,
    status: 'reviewed',
    reviewed_by: 'reviewer',
    reviewed_at: '2026-01-02',
  })
  assert.equal(g?.needs_review, true)
  assert.equal(g?.reviewed_by, 'reviewer')
  assert.equal(g?.reviewed_at, '2026-01-02')
  assert.deepEqual(g?.alternatives, [{ id: 'push-up', name: 'Push-up' }])
  assert.equal(parseGuidance({ ...full, needs_review: undefined })?.needs_review, undefined)
})

test('parseGuidance drops an alternative without a bank id or a name', () => {
  const g = parseGuidance({
    ...full,
    alternatives: [
      'push-up',
      { id: 'Bad Id', name: 'x' },
      { id: 'ok-id' },
      { id: 'ok-id', name: ' Fine ' },
    ],
  })
  assert.deepEqual(g?.alternatives, [{ id: 'ok-id', name: 'Fine' }])
})

test('parseGuidance returns null when there is neither a summary nor a step, so the cues show', () => {
  assert.equal(parseGuidance({}), null)
  assert.equal(parseGuidance({ ...full, summary: ' ', steps: [] }), null)
  assert.equal(parseGuidance({ ...full, steps: [] })?.summary, 'A press.')
  assert.equal(parseGuidance('x'), null)
})

test('a cache is accepted only with the current schema', () => {
  assert.equal(isGuidanceCache({ schema: GUIDANCE_SCHEMA, version: 'v', items: {} }), true)
  assert.equal(isGuidanceCache({ schema: GUIDANCE_SCHEMA - 1, version: 'v', items: {} }), false)
  assert.equal(isGuidanceCache({ version: 'v', items: {} }), false)
})
