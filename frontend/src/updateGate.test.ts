import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createUpdateGate, createUpdater, type WorkoutState } from './updateGate.ts'

type State = { workout: WorkoutState } | { hidden: boolean } | { sheet: boolean }

const apply = (gate: ReturnType<typeof createUpdateGate>, s: State): void => {
  if ('workout' in s) gate.setWorkout(s.workout)
  else if ('hidden' in s) gate.setHidden(s.hidden)
  else gate.setSheetOpen(s.sheet)
}

const IDLE_HIDDEN: State[] = [{ workout: 'idle' }, { hidden: true }]

test('a waiting step runs only off screen with no workout and no open sheet, once', async () => {
  type Step = State | { waiting: string }
  const run = async (steps: Step[]): Promise<string[]> => {
    const ran: string[] = []
    const gate = createUpdateGate()
    for (const step of steps) {
      if ('waiting' in step) gate.waiting(() => ran.push(step.waiting))
      else apply(gate, step)
      await Promise.resolve()
    }
    return ran
  }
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
    {
      name: 'hidden again after it ran',
      steps: [...IDLE_HIDDEN, { waiting: 'take over' }, { hidden: false }, { hidden: true }],
      ran: ['take over'],
    },
  ]
  for (const c of cases) assert.deepEqual(await run(c.steps), c.ran, c.name)
})

test('the take-over and its reload, as main.tsx wires them', async () => {
  type Step =
    | State
    | 'a new version is waiting'
    | 'the new worker controls the page'
    | 'another page took over'
    | 'the waiting worker is gone'
    | 'Reload pressed'
  /** `wasControlled`: a worker served the page when it started (default), else this is the first install. */
  const run = async (steps: Step[], wasControlled = true): Promise<string[]> => {
    const log: string[] = []
    const gate = createUpdateGate()
    let waiting = false
    let controllerChanged = (): void => {}
    const takeOver = createUpdater({
      gate,
      updateSW: () => log.push('skip waiting'),
      hasWaiting: () => waiting,
      onControllerChange: (handler) => {
        controllerChanged = handler
      },
      wasControlled: Promise.resolve(wasControlled),
      reload: () => log.push('reload'),
    })
    await Promise.resolve()
    for (const step of steps) {
      if (step === 'a new version is waiting') {
        // vite-plugin-pwa's onNeedRefresh
        waiting = true
        gate.waiting(takeOver)
      } else if (step === 'the new worker controls the page' || step === 'another page took over') {
        waiting = false
        controllerChanged()
      } else if (step === 'the waiting worker is gone') waiting = false
      else if (step === 'Reload pressed') gate.applyWaiting()
      else apply(gate, step)
      await Promise.resolve()
    }
    return log
  }
  const cases: { name: string; steps: Step[]; wasControlled?: boolean; log: string[] }[] = [
    {
      name: 'the first install claims the page: same version, no reload',
      wasControlled: false,
      steps: [...IDLE_HIDDEN, 'the new worker controls the page'],
      log: [],
    },
    {
      // No controller after a hard reload, but an active worker: wasControlled is true.
      name: 'a hard-reloaded page hears another page take over: reload through the gate',
      wasControlled: true,
      steps: [
        { workout: 'active' },
        { hidden: true },
        'another page took over',
        { workout: 'idle' },
      ],
      log: ['reload'],
    },
    {
      name: 'the take-over, then the new worker in control: one reload',
      steps: [
        ...IDLE_HIDDEN,
        'a new version is waiting',
        'the new worker controls the page',
        'the new worker controls the page',
      ],
      log: ['skip waiting', 'reload'],
    },
    {
      name: "another page's take-over during a workout does not reload",
      steps: [{ workout: 'active' }, { hidden: true }, 'another page took over'],
      log: [],
    },
    {
      name: 'Reload pressed mid-workout forces the take-over and its reload',
      steps: [
        { workout: 'active' },
        'a new version is waiting',
        'Reload pressed',
        'the new worker controls the page',
      ],
      log: ['skip waiting', 'reload'],
    },
    {
      name: 'Reload pressed when no worker is waiting any more reloads at once',
      steps: [
        { workout: 'active' },
        'a new version is waiting',
        'the waiting worker is gone',
        'Reload pressed',
      ],
      log: ['reload'],
    },
    {
      name: 'forced does not persist: the next version waits for the conditions',
      steps: [
        { workout: 'active' },
        'a new version is waiting',
        'Reload pressed',
        'a new version is waiting',
      ],
      log: ['skip waiting'],
    },
  ]
  for (const c of cases) assert.deepEqual(await run(c.steps, c.wasControlled), c.log, c.name)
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

test('an automatic reload waits unless the app is known idle with no sheet open', () => {
  const cases: { name: string; workout: WorkoutState; sheet: boolean; busy: boolean }[] = [
    { name: 'workout running', workout: 'active', sheet: false, busy: true },
    { name: 'sheet open', workout: 'idle', sheet: true, busy: true },
    { name: 'idle, no sheet', workout: 'idle', sheet: false, busy: false },
    { name: 'not known yet (sign-in, a form)', workout: 'unknown', sheet: false, busy: true },
  ]
  for (const c of cases) {
    const gate = createUpdateGate()
    gate.setWorkout(c.workout)
    gate.setSheetOpen(c.sheet)
    assert.equal(gate.busy(), c.busy, c.name)
  }
})
