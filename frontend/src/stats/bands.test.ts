import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import {
  ADHERENCE_FLOOR,
  BAND_GROUPS as COACH_GROUPS,
  bandsFor as coachBandsFor,
  GROUP_MUSCLES,
  HIGH_EFFORT,
  LOW_EFFORT,
  MAX_COUNTED_SECONDS,
  RECENT_EFFORTS,
  SKIP_MIN_WORKOUTS,
} from '../../../coach/config.ts'
import {
  BAND_GROUPS,
  bandsFor,
  EFFORT_HIGH,
  EFFORT_LOW,
  EFFORT_RECENT,
  groupOfMuscle,
} from './bands.ts'
import { isCountedDuration } from './duration.ts'

// The coach and the charts read one file (data/coach-bands.json); these tests fail the day one
// reader stops using it or computes the numbers differently.
describe('the coach and the charts read the same bands', () => {
  it('list the same groups in the same order', () => {
    assert.deepEqual([...BAND_GROUPS], [...COACH_GROUPS])
  })

  it('scale to the same bands for every experience and goal', () => {
    const experiences = ['beginner', 'intermediate', 'advanced'] as const
    const goals = [
      'powerbuilding',
      'hypertrophy',
      'strength',
      'fat_loss',
      'maintenance',
      'general_fitness',
    ]
    for (const experience of experiences) {
      for (const goal of goals) {
        const coach = coachBandsFor({ experience, goal: goal as 'maintenance' })
        assert.deepEqual(bandsFor({ experience, goal }), coach, `${experience} / ${goal}`)
      }
    }
  })

  it('give an unknown profile the intermediate bands', () => {
    assert.deepEqual(
      bandsFor({ experience: null, goal: null }),
      coachBandsFor({ experience: 'intermediate', goal: 'hypertrophy' }),
    )
  })

  it('share the effort thresholds', () => {
    assert.equal(EFFORT_HIGH, HIGH_EFFORT)
    assert.equal(EFFORT_LOW, LOW_EFFORT)
    assert.equal(EFFORT_RECENT, RECENT_EFFORTS)
    assert.equal(typeof ADHERENCE_FLOOR, 'number')
  })

  it('map every muscle the coach groups to the same group', () => {
    for (const [group, muscles] of Object.entries(GROUP_MUSCLES)) {
      for (const muscle of muscles) assert.equal(groupOfMuscle(muscle), group, muscle)
    }
    assert.equal(groupOfMuscle('Forearms'), null)
  })
})

describe('the workout length limit is one number', () => {
  it('the app counts exactly what the coach counts, up to the shared limit', () => {
    assert.equal(MAX_COUNTED_SECONDS, 6 * 3600)
    assert.equal(isCountedDuration(MAX_COUNTED_SECONDS), true)
    assert.equal(isCountedDuration(MAX_COUNTED_SECONDS + 1), false)
    assert.equal(isCountedDuration(0), false)
  })
  it('skip rates need four workouts', () => {
    assert.equal(SKIP_MIN_WORKOUTS, 4)
  })
})
