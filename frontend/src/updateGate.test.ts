import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createUpdateGate, type WorkoutState } from './updateGate.ts'

type Step =
  | { workout: WorkoutState }
  | { hidden: boolean }
  | { sheet: boolean }
  | { waiting: string }
  | 'take over waiting'
  | 'new worker controls the page'
  | 'reload pressed'

/**
 * Runs the steps, letting the gate's microtask settle after each, and returns the steps it ran in order.
 * 'take over waiting' is main.tsx's take-over: when it runs it queues its own reload for the moment the new
 * worker controls the page, forced when the take-over was.
 */
const run = async (steps: Step[]): Promise<string[]> => {
  const ran: string[] = []
  const gate = createUpdateGate()
  let onControl = (): void => {}
  for (const step of steps) {
    if (step === 'reload pressed') gate.applyWaiting()
    else if (step === 'take over waiting') {
      gate.waiting((forced) => {
        ran.push(forced ? 'take over (forced)' : 'take over')
        onControl = () => gate.waiting(() => ran.push('reload'), forced)
      })
    } else if (step === 'new worker controls the page') onControl()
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
      name: 'a take-over off screen reloads by itself (no onNeedReload on an uncontrolled page)',
      steps: [...IDLE_HIDDEN, 'take over waiting', 'new worker controls the page'],
      ran: ['take over', 'reload'],
    },
    {
      name: 'Reload pressed during a workout forces the take-over and its reload',
      steps: [
        { workout: 'active' },
        'take over waiting',
        'reload pressed',
        'new worker controls the page',
      ],
      ran: ['take over (forced)', 'reload'],
    },
    {
      name: 'forced resets after use: the next version waits for the conditions again',
      steps: [
        { workout: 'active' },
        'take over waiting',
        'reload pressed',
        'new worker controls the page',
        { waiting: 'next version' },
      ],
      ran: ['take over (forced)', 'reload'],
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

test('an automatic reload is held while a workout runs or a sheet is open', () => {
  const cases: { name: string; workout: WorkoutState; sheet: boolean; busy: boolean }[] = [
    { name: 'workout running', workout: 'active', sheet: false, busy: true },
    { name: 'sheet open', workout: 'idle', sheet: true, busy: true },
    { name: 'idle, no sheet', workout: 'idle', sheet: false, busy: false },
    { name: 'not known yet', workout: 'unknown', sheet: false, busy: false },
  ]
  for (const c of cases) {
    const gate = createUpdateGate()
    gate.setWorkout(c.workout)
    gate.setSheetOpen(c.sheet)
    assert.equal(gate.busy(), c.busy, c.name)
  }
})

test('applyWaiting says whether anything was waiting', () => {
  const gate = createUpdateGate()
  assert.equal(gate.applyWaiting(), false)
  gate.waiting(() => {})
  assert.equal(gate.applyWaiting(), true)
})
