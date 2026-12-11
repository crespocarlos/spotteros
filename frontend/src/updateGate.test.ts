import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createUpdateGate, type WorkoutState } from './updateGate.ts'

type Step =
  | { workout: WorkoutState }
  | { hidden: boolean }
  | { sheet: boolean }
  | { waiting: string }
  | 'reload pressed'

/** Runs the steps, letting the gate's microtask settle after each, and returns the steps it ran in order. */
const run = async (steps: Step[]): Promise<string[]> => {
  const ran: string[] = []
  const gate = createUpdateGate()
  for (const step of steps) {
    if (step === 'reload pressed') gate.applyWaiting()
    else if ('workout' in step) gate.setWorkout(step.workout)
    else if ('hidden' in step) gate.setHidden(step.hidden)
    else if ('sheet' in step) gate.setSheetOpen(step.sheet)
    else gate.waiting(() => ran.push(step.waiting))
    await Promise.resolve()
  }
  return ran
}

const IDLE_HIDDEN: Step[] = [{ workout: 'idle' }, { hidden: true }]

test('a waiting step runs only off screen with no workout and no open sheet, once', async () => {
  const cases: { name: string; steps: Step[]; ran: string[] }[] = [
    {
      name: 'idle and hidden',
      steps: [...IDLE_HIDDEN, { waiting: 'take over' }],
      ran: ['take over'],
    },
    { name: 'idle but on screen', steps: [{ workout: 'idle' }, { waiting: 'take over' }], ran: [] },
    {
      name: 'hidden before the app knows (sign-in, a form, loading)',
      steps: [{ hidden: true }, { waiting: 'take over' }],
      ran: [],
    },
    {
      name: 'hidden during a workout',
      steps: [{ workout: 'active' }, { hidden: true }, { waiting: 'take over' }],
      ran: [],
    },
    {
      name: 'the workout ends while the page is hidden',
      steps: [
        { workout: 'active' },
        { hidden: true },
        { waiting: 'take over' },
        { workout: 'idle' },
      ],
      ran: ['take over'],
    },
    {
      name: 'the effort sheet is open after the workout',
      steps: [...IDLE_HIDDEN, { sheet: true }, { waiting: 'take over' }],
      ran: [],
    },
    {
      name: 'the effort sheet closes while the page is hidden',
      steps: [...IDLE_HIDDEN, { sheet: true }, { waiting: 'take over' }, { sheet: false }],
      ran: ['take over'],
    },
    { name: 'nothing is waiting', steps: IDLE_HIDDEN, ran: [] },
    {
      name: 'hidden again after it ran',
      steps: [...IDLE_HIDDEN, { waiting: 'take over' }, { hidden: false }, { hidden: true }],
      ran: ['take over'],
    },
    {
      name: 'the reload after another page took over waits for the same conditions',
      steps: [{ workout: 'active' }, { hidden: true }, { waiting: 'reload' }, { workout: 'idle' }],
      ran: ['reload'],
    },
    {
      name: 'Reload pressed during a workout runs the waiting step, and the reload after it',
      steps: [
        { workout: 'active' },
        { waiting: 'take over' },
        'reload pressed',
        { waiting: 'reload' },
      ],
      ran: ['take over', 'reload'],
    },
  ]
  for (const c of cases) assert.deepEqual(await run(c.steps), c.ran, c.name)
})

test('ending a workout and opening a sheet in the same turn is one change', async () => {
  const ran: string[] = []
  const gate = createUpdateGate()
  gate.setHidden(true)
  gate.setWorkout('active')
  gate.waiting(() => ran.push('take over'))
  await Promise.resolve()
  gate.setWorkout('idle')
  gate.setSheetOpen(true)
  await Promise.resolve()
  assert.deepEqual(ran, [])
})

test('applyWaiting says whether anything was waiting', () => {
  const gate = createUpdateGate()
  assert.equal(gate.applyWaiting(), false)
  gate.waiting(() => {})
  assert.equal(gate.applyWaiting(), true)
})
