import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createUpdateGate, type WorkoutState } from './updateGate.ts'

type Step = { workout: WorkoutState } | { hidden: boolean } | { waiting: true }

const run = (steps: Step[]): number => {
  let applied = 0
  const gate = createUpdateGate()
  for (const step of steps) {
    if ('workout' in step) gate.setWorkout(step.workout)
    else if ('hidden' in step) gate.setHidden(step.hidden)
    else gate.waiting(() => applied++)
  }
  return applied
}

test('a waiting version takes over only off screen with no workout running, and once', () => {
  const cases: { name: string; steps: Step[]; applied: number }[] = [
    {
      name: 'idle and hidden',
      steps: [{ workout: 'idle' }, { hidden: true }, { waiting: true }],
      applied: 1,
    },
    { name: 'idle but on screen', steps: [{ workout: 'idle' }, { waiting: true }], applied: 0 },
    {
      name: 'hidden before the app knows about a workout',
      steps: [{ hidden: true }, { waiting: true }],
      applied: 0,
    },
    {
      name: 'hidden during a workout',
      steps: [{ workout: 'active' }, { hidden: true }, { waiting: true }],
      applied: 0,
    },
    {
      name: 'the workout ends while the page is on screen, then the page is hidden',
      steps: [{ workout: 'active' }, { waiting: true }, { workout: 'idle' }, { hidden: true }],
      applied: 1,
    },
    {
      name: 'the workout ends while the page is hidden',
      steps: [{ workout: 'active' }, { hidden: true }, { waiting: true }, { workout: 'idle' }],
      applied: 1,
    },
    { name: 'nothing is waiting', steps: [{ workout: 'idle' }, { hidden: true }], applied: 0 },
    {
      name: 'hidden again after taking over',
      steps: [
        { workout: 'idle' },
        { waiting: true },
        { hidden: true },
        { hidden: false },
        { hidden: true },
      ],
      applied: 1,
    },
  ]
  for (const c of cases) assert.equal(run(c.steps), c.applied, c.name)
})
