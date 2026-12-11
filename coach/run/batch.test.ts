process.env.SPOTTER_NO_DOTENV = '1';

import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import type { ScratchDb } from '../../db/testing/scratch.ts';
import { stripTlsParams } from '../../lib/db/client.ts';
import { shortId } from '../../lib/identity/resolve.ts';
import { SCHEDULE_VERSION } from '../../lib/schedule/version.ts';
import { DEFAULT_MAX_USERS_PER_RUN, maxUsersPerRun, PERSON_RESERVE_MS, promptVersionFor } from '../config.ts';
import { deploymentLanguage } from '../i18n/index.ts';
import { modelApiError } from '../model/api-error.ts';
import type { MessagesApi, ModelClient } from '../model/llm.ts';
import { anthropicClient } from '../model/llm.ts';
import { makeDb } from '../test-db.ts';
import { firstChoice, LEGACY_PROFILE, legacySchedule, personIdOf, personOf, seedPerson } from '../test-seed.ts';
import type { Db } from '../types.ts';
import { NoValidPlanError, RunError } from '../types.ts';
import { buildAlert, renderSummary } from './alerts.ts';
import type { BatchOptions } from './batch.ts';
import { RunLimitError, reasonOf, runBatch } from './batch.ts';
import { buildForUser } from './run.ts';

const TODAY = '2026-12-01';
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const closers: (() => Promise<void>)[] = [];
after(async () => {
  await Promise.all(closers.map((c) => c()));
});

async function world() {
  const { db, close } = await makeDb();
  closers.push(close);
  await seedPerson(db, { name: 'expired', userId: id(1), schedule: { toDate: '2026-11-30' } });
  await seedPerson(db, { name: 'ends_tomorrow', userId: id(2), schedule: { toDate: '2026-12-02' } });
  await seedPerson(db, { name: 'fresh', userId: id(3) });
  await seedPerson(db, { name: 'later', userId: id(4), schedule: { toDate: '2026-12-20' } });
  await seedPerson(db, { name: 'gone', userId: id(5), removed: true });
  return db;
}
const base = { allExpired: true, personId: '', fallbackOnly: true, model: 'm', dryRun: false, today: TODAY } satisfies BatchOptions;
const people = (list: { person: unknown }[]) => list.map((s) => s.person);
/** The people of `world()` in the order the batch visits them: no schedule first, then the oldest end date (`dueUsers`). */
const VISIT_ORDER = ['fresh', 'expired', 'ends_tomorrow'];
/** The short ids of `names` in the order the batch visits them. */
const visited = (...names: string[]) => [...names].sort((a, b) => VISIT_ORDER.indexOf(a) - VISIT_ORDER.indexOf(b)).map(personOf);
const state = async (db: Db) =>
  JSON.stringify(
    await Promise.all(
      [
        'SELECT user_id, number, status FROM blocks ORDER BY id',
        'SELECT user_id, to_date FROM schedules ORDER BY user_id',
        'SELECT COUNT(*) AS n FROM schedule_history',
        'SELECT COUNT(*) AS n FROM block_exercises',
        'SELECT id, consumed_at FROM session_notes ORDER BY id',
      ].map(async (q) => (await db.query(q)).rows),
    ),
  );

test('every due person gets a saved block, the others are untouched, and a second run does nothing', async () => {
  const db = await world();
  await db.query("INSERT INTO session_notes (user_id, text) VALUES ($1, 'tight shoulder')", [id(1)]);
  const laterBefore = JSON.stringify((await db.query('SELECT * FROM schedules WHERE user_id = $1', [id(4)])).rows);
  const summary = await runBatch(db, base);
  assert.deepEqual(people(summary.saved), visited('ends_tomorrow', 'expired', 'fresh'));
  assert.deepEqual([summary.skipped, summary.failed], [[], []]);
  const sched = Object.fromEntries((await db.query('SELECT a.name, s.from_date, s.to_date, s.content FROM schedules s JOIN allowed_users a USING (user_id)')).rows.map((r) => [r.name, r]));
  assert.deepEqual([sched.expired.from_date, sched.expired.to_date], ['2026-12-01', '2026-12-28'], 'expired: starts today');
  assert.deepEqual([sched.ends_tomorrow.from_date, sched.ends_tomorrow.to_date], ['2026-12-01', '2026-12-28'], 'ends tomorrow: the swap is immediate, so the new block starts today');
  assert.equal(sched.fresh.from_date, '2026-12-01');
  assert.equal(JSON.parse(String(sched.expired.content)).title, 'Workout 23');
  assert.equal(JSON.parse(String(sched.fresh.content)).title, 'Workout 23');
  assert.equal(JSON.parse(String(sched.fresh.content)).schema_version, SCHEDULE_VERSION, 'a fallback block carries the schedule version');
  assert.equal(JSON.stringify((await db.query('SELECT * FROM schedules WHERE user_id = $1', [id(4)])).rows), laterBefore, 'not due: untouched');
  assert.equal((await db.query('SELECT 1 FROM blocks WHERE user_id = $1 AND number = 23', [id(4)])).rows.length, 0);
  assert.equal((await db.query('SELECT 1 FROM blocks WHERE user_id = $1 AND number = 23', [id(5)])).rows.length, 0);
  assert.equal((await db.query('SELECT consumed_at FROM session_notes')).rows[0]?.consumed_at, null, 'a plan chosen without a model leaves the notes for the next block');
  const active = await db.query("SELECT user_id FROM blocks WHERE status = 'active'");
  assert.equal(active.rows.length, 3, 'one live block each, the old ones archived');

  const again = await state(db);
  const second = await runBatch(db, base);
  assert.deepEqual([second.saved, second.skipped, second.failed], [[], [], []]);
  assert.equal(await state(db), again, 'a second run on the same day changes nothing');
});

test('a model run saves through the same path, with the model, prompt version and hash on the block', async () => {
  const db = await world();
  const { client } = firstChoice();
  const summary = await runBatch(db, { ...base, allExpired: false, personId: personIdOf('fresh'), fallbackOnly: false, model: 'stub-model', client });
  assert.deepEqual(people(summary.saved), [personOf('fresh')]);
  const block = (await db.query('SELECT model, prompt_version, input_hash, coach_note, status, source FROM blocks WHERE user_id = $1 AND number = 23', [id(3)])).rows[0];
  assert.equal(block?.model, 'stub-model');
  // A run asks in the deployment's language and records it (`coach-<version>`, `+<language>` unless English).
  assert.equal(block?.prompt_version, promptVersionFor(deploymentLanguage()));
  assert.match(String(block?.input_hash), /^[0-9a-f]{64}$/);
  assert.equal(block?.coach_note, 'A note.');
  assert.deepEqual([block?.status, block?.source], ['active', 'coach']);
  const live = JSON.parse(String((await db.query('SELECT content FROM schedules WHERE user_id = $1', [id(3)])).rows[0]?.content));
  assert.ok(live.days.every((d: { coach_brief: string }) => d.coach_brief === 'Heavy lift first.'));
  assert.equal(live.schema_version, SCHEDULE_VERSION);
});

test('a model run consumes the newest notes it was shown and leaves older ones for the next block', async () => {
  const db = await world();
  for (let n = 1; n <= 12; n++) {
    await db.query('INSERT INTO session_notes (user_id, text, created_at) VALUES ($1, $2, $3)', [id(3), `note ${n}`, `2026-11-${String(n).padStart(2, '0')}`]);
  }
  const { client } = firstChoice();
  await runBatch(db, { ...base, allExpired: false, personId: personIdOf('fresh'), fallbackOnly: false, model: 'stub-model', client });
  const notes = (await db.query('SELECT text, consumed_at FROM session_notes ORDER BY created_at')).rows;
  assert.deepEqual(
    notes.filter((n) => n.consumed_at === null).map((n) => n.text),
    ['note 1', 'note 2'],
    'the two oldest were never sent',
  );
  assert.equal(notes.filter((n) => n.consumed_at !== null).length, 10);
});

test('a person who asked for a new block gets one from the daily run: it starts today, the model is told the reason, and the request is closed on the block', async () => {
  const db = await world();
  await db.query("UPDATE preferences SET block_request_at = '2026-11-30 18:00:00', block_request_reason = 'too_hard' WHERE user_id = $1", [id(4)]);
  const { client, calls } = firstChoice();
  const summary = await runBatch(db, { ...base, fallbackOnly: false, model: 'stub-model', client });
  assert.ok(people(summary.saved).includes(personOf('later')), 'due because they asked, though their block runs to 2026-12-20');
  const live = (await db.query('SELECT from_date, content FROM schedules WHERE user_id = $1', [id(4)])).rows[0];
  assert.equal(live?.from_date, TODAY, 'the new block replaces the current one today');
  const { inputs } = JSON.parse(String(live?.content));
  const saved = (await db.query('SELECT goal, days_min, days_max FROM preferences WHERE user_id = $1', [id(4)])).rows[0];
  assert.deepEqual([inputs.planner, inputs.request], ['model', { reason: 'too_hard' }], 'what the coach used: the model, and the reason');
  assert.deepEqual([inputs.profile.goal, inputs.profile.days_min, inputs.profile.days_max], [saved?.goal, saved?.days_min, saved?.days_max]);
  const asked = calls.filter((c) => JSON.stringify(c).includes('asked to replace their current block'));
  assert.equal(asked.length, 1, 'only the person who asked has the line, once');
  assert.match(JSON.stringify(asked[0]), /felt too hard/);
  const block = (await db.query("SELECT requested_at, request_reason FROM blocks WHERE user_id = $1 AND status = 'active'", [id(4)])).rows[0];
  assert.deepEqual(block, { requested_at: '2026-11-30 18:00:00', request_reason: 'too_hard' });
  assert.equal((await db.query('SELECT block_request_at FROM preferences WHERE user_id = $1', [id(4)])).rows[0]?.block_request_at, null);
  const second = await runBatch(db, { ...base, fallbackOnly: false, model: 'stub-model', client });
  assert.deepEqual(second.saved, [], 'fulfilled: not due again');
});

test('--user builds for a person who is not due', async () => {
  const db = await world();
  const summary = await runBatch(db, { ...base, allExpired: false, personId: personIdOf('later') });
  assert.deepEqual(people(summary.saved), [personOf('later')]);
  assert.equal(summary.saved[0]?.from_date, TODAY, 'the swap is immediate, so the block starts today');
});

test('when the model fails, cannot be reached or is refused, the fallback plan is saved with the reason', async () => {
  const cases: [string, ModelClient, RegExp][] = [
    [
      'http 400',
      {
        async createMessage() {
          throw Object.assign(new Error('bad request'), { status: 400 });
        },
      },
      /HTTP 400/,
    ],
    [
      'unreachable',
      {
        async createMessage() {
          // A fetch rejection: its message can quote COACH_BASE_URL with credentials.
          throw Object.assign(new TypeError('fetch failed SENTINEL https://u:k@x'), { cause: { code: 'ECONNREFUSED' } });
        },
      },
      /^the model call failed on attempt 3 \(no response \(TypeError ECONNREFUSED\)\)$/,
    ],
    [
      'an error body sent with a 200',
      {
        async createMessage() {
          throw modelApiError(undefined, { error: { code: 'insufficient_quota', message: 'SENTINEL' } });
        },
      },
      /^the model call failed on attempt 3 \(model API returned an error \(insufficient_quota\)\)$/,
    ],
    [
      'no tool call',
      {
        async createMessage() {
          return { toolInput: null, usage: { inputTokens: 1, outputTokens: 1 }, stopReason: 'end_turn' };
        },
      },
      /./,
    ],
  ];
  for (const [name, client, reason] of cases) {
    const db = await world();
    await db.query("INSERT INTO session_notes (user_id, text) VALUES ($1, 'tight shoulder')", [id(3)]);
    const warned: string[] = [];
    const summary = await runBatch(db, { ...base, allExpired: false, personId: personIdOf('fresh'), fallbackOnly: false, client, detail: true, warn: (m) => warned.push(m) });
    assert.ok(!JSON.stringify(summary).includes('SENTINEL'), `${name}: the raw message stays out of the summary`);
    if (name === 'unreachable') assert.ok(warned.includes('the model call failed, in full: fetch failed SENTINEL https://u:k@x'), warned.join('\n'));
    assert.deepEqual([people(summary.saved), summary.failed], [[personOf('fresh')], []], name);
    assert.equal((await db.query('SELECT consumed_at FROM session_notes')).rows[0]?.consumed_at, null, `${name}: the model never read the note, so it stays pending`);
    assert.equal(summary.saved[0]?.fallbackUsed, true, name);
    assert.match(String(summary.saved[0]?.fallbackReason), reason, name);
    assert.equal((await db.query('SELECT COUNT(*) AS n FROM blocks WHERE user_id = $1 AND number = 23', [id(3)])).rows[0]?.n, '1', name);
  }
});

test('a requester skipped because the model is down keeps their block; the skip alerts once the request is more than 2 days old', async () => {
  const down: ModelClient = {
    async createMessage() {
      throw Object.assign(new Error('connect ECONNREFUSED 10.0.0.1:443'), { code: 'ECONNREFUSED' });
    },
  };
  for (const [askedAt, urgent] of [
    ['2026-12-01 06:00:00', false],
    ['2026-11-27 06:00:00', true],
  ] as const) {
    const db = await world();
    await db.query('UPDATE preferences SET block_request_at = $2 WHERE user_id = $1', [id(4), askedAt]);
    const summary = await runBatch(db, { ...base, fallbackOnly: false, client: down });
    const skip = summary.skipped.find((s) => s.person === personOf('later'));
    assert.match(skip?.reason ?? '', /runs until 2026-12-20/, askedAt);
    assert.equal(skip?.urgent, urgent, askedAt);
    const reason = buildAlert(summary).reasons.find((r) => r.person === personOf('later'));
    assert.equal(reason?.info, urgent ? undefined : true, `${askedAt}: an old request alerts`);
    assert.equal((await db.query('SELECT block_request_at FROM preferences WHERE user_id = $1', [id(4)])).rows[0]?.block_request_at, askedAt, 'the request stays open');
  }
});

test('an all-expired run does not set a month-long fallback while the live block has days left and the model is unavailable', async () => {
  const down: ModelClient = {
    async createMessage() {
      throw Object.assign(new Error('connect ECONNREFUSED 10.0.0.1:443'), { code: 'ECONNREFUSED' });
    },
  };
  const db = await world();
  const before = JSON.stringify((await db.query('SELECT * FROM schedules WHERE user_id = $1', [id(2)])).rows);
  const summary = await runBatch(db, { ...base, fallbackOnly: false, client: down });
  assert.deepEqual(people(summary.skipped), [personOf('ends_tomorrow')], 'the block that runs until tomorrow waits for the next run');
  assert.match(summary.skipped[0]?.reason ?? '', /ECONNREFUSED.*runs until 2026-12-02.*next run tries again/);
  // A block that ends within 2 days is urgent (alerts); --all-expired only skips blocks due by tomorrow, so every such skip is.
  assert.equal(summary.skipped[0]?.urgent, true);
  assert.deepEqual(people(summary.saved), visited('expired', 'fresh'), 'an ended block, or none, still gets the fallback');
  assert.deepEqual(summary.failed, []);
  assert.equal(summary.saved[0]?.fallbackCause, 'unavailable');
  assert.equal(JSON.stringify((await db.query('SELECT * FROM schedules WHERE user_id = $1', [id(2)])).rows), before, 'the skipped person is untouched');
  assert.equal((await db.query('SELECT 1 FROM blocks WHERE user_id = $1 AND number = 23', [id(2)])).rows.length, 0);

  // Other causes are not retried: a model that answered with no usable plan is saved as a fallback.
  const noTool: ModelClient = {
    async createMessage() {
      return { toolInput: null, usage: { inputTokens: 1, outputTokens: 1 }, stopReason: 'end_turn' };
    },
  };
  const rejected = await runBatch(await world(), { ...base, fallbackOnly: false, client: noTool });
  assert.deepEqual(people(rejected.saved), visited('ends_tomorrow', 'expired', 'fresh'));
  assert.equal(rejected.saved[0]?.fallbackCause, 'rejected');

  // A person asked for by name always gets a block.
  const named = await runBatch(await world(), { ...base, allExpired: false, personId: personIdOf('ends_tomorrow'), fallbackOnly: false, client: down });
  assert.deepEqual(people(named.saved), [personOf('ends_tomorrow')]);
});

test('a hard violation saves nothing for that person and the others are still saved', async () => {
  const db = await world();
  const build: BatchOptions['build'] = async (d, o) => {
    if (o.personId === personIdOf('expired')) throw new NoValidPlanError([{ rule: 'slot_filled', severity: 'hard', day: 0, slot: 1, detail: 'no exercise' }]);
    return buildForUser(d, o);
  };
  const summary = await runBatch(db, { ...base, build });
  assert.deepEqual(people(summary.saved), visited('ends_tomorrow', 'fresh'));
  assert.deepEqual(people(summary.failed), [personOf('expired')]);
  assert.match(summary.failed[0]?.reason ?? '', /slot_filled/);
  assert.equal((await db.query('SELECT 1 FROM blocks WHERE user_id = $1 AND number = 23', [id(1)])).rows.length, 0);
  assert.equal((await db.query("SELECT 1 FROM blocks WHERE user_id = $1 AND status = 'active'", [id(1)])).rows.length, 0, 'the old live block is not archived either');
});

test('tokens spent on a person who then fails still count in the run total: no valid plan, a save that fails, and answers that all fail validation', async () => {
  const noTool: ModelClient = {
    async createMessage() {
      return { toolInput: null, usage: { inputTokens: 100, outputTokens: 10 }, stopReason: 'end_turn' };
    },
  };
  // 1. the model answers, then no valid plan can be made (the error carries what was spent)
  const noPlan = async (d: Db, o: Parameters<typeof buildForUser>[1]) => {
    if (o.personId !== personIdOf('expired')) return buildForUser(d, { ...o, client: noTool });
    throw Object.assign(new NoValidPlanError([{ rule: 'slot_filled', severity: 'hard', day: 0, slot: 1, detail: 'no exercise' }]), { usage: { inputTokens: 300, outputTokens: 30 } });
  };
  const logs: string[] = [];
  const one = await runBatch(await world(), { ...base, fallbackOnly: false, model: 'stub-model', client: noTool, build: noPlan, log: (m) => logs.push(m) });
  assert.deepEqual(people(one.failed), [personOf('expired')]);
  // two people saved with a fallback after three rejected attempts each (3 x 100 / 3 x 10), plus the failed person's 300 / 30
  assert.equal(one.usage.inputTokens, 900, 'the failed person counts');
  assert.equal(one.usage.outputTokens, 90);
  assert.ok(logs.some((m) => new RegExp(`${personOf('expired')}: 300 input and 30 output tokens before no valid plan`).test(m)));

  // 2. a save that fails after the model answered
  const brokenSave = async (d: Db, o: Parameters<typeof buildForUser>[1]) => ({ ...(await buildForUser(d, { ...o, client: noTool })), userId: id(999) });
  const two = await runBatch(await world(), { ...base, allExpired: false, personId: personIdOf('fresh'), fallbackOnly: false, model: 'stub-model', client: noTool, build: brokenSave });
  assert.deepEqual(people(two.failed), [personOf('fresh')]);
  assert.equal(two.usage.inputTokens, 300, 'three attempts of 100 input tokens were spent before the save failed');
  assert.equal(two.usage.outputTokens, 30);
});

test('a block number another run saved first is skipped, not failed, and changes nothing for that person', async () => {
  const db = await world();
  const build: BatchOptions['build'] = async (d, o) => {
    const built = await buildForUser(d, o);
    if (o.personId === personIdOf('expired')) {
      await d.query("INSERT INTO blocks (user_id, number, phase, from_date, to_date, status) VALUES ($1, $2, 'intensity', '2026-12-01', '2026-12-28', 'active')", [built.userId, built.blockNumber]);
    }
    return built;
  };
  const before = JSON.stringify((await db.query('SELECT content FROM schedules WHERE user_id = $1', [id(1)])).rows);
  const summary = await runBatch(db, { ...base, build });
  assert.deepEqual(people(summary.skipped), [personOf('expired')]);
  assert.deepEqual(people(summary.saved), visited('ends_tomorrow', 'fresh'));
  assert.deepEqual(summary.failed, []);
  assert.equal(JSON.stringify((await db.query('SELECT content FROM schedules WHERE user_id = $1', [id(1)])).rows), before);
});

test('when the time budget cannot cover another worst-case person, the rest are deferred: never started, kept on their block and reported', async () => {
  const db = await world();
  let now = 0;
  const started: string[] = [];
  // The first person takes 5 seconds, which leaves less than one worst-case person of the budget.
  const build: BatchOptions['build'] = async (d, o) => {
    started.push(shortId(o.personId));
    const built = await buildForUser(d, o);
    now += 5000;
    return built;
  };
  const expiredBefore = JSON.stringify((await db.query('SELECT content, to_date FROM schedules WHERE user_id = $1', [id(1)])).rows);
  const summary = await runBatch(db, { ...base, build, clock: () => now, deadline: PERSON_RESERVE_MS + 1000 });
  assert.deepEqual(started, [personOf('fresh')], 'only the longest-waiting person was started');
  assert.deepEqual(people(summary.saved), [personOf('fresh')]);
  assert.deepEqual(summary.deferred, [
    { person: personOf('expired'), urgent: true },
    { person: personOf('ends_tomorrow'), urgent: false },
  ]);
  assert.deepEqual([summary.failed, summary.skipped], [[], []]);
  assert.equal(JSON.stringify((await db.query('SELECT content, to_date FROM schedules WHERE user_id = $1', [id(1)])).rows), expiredBefore, 'a deferred person keeps the expired block');
  assert.match(renderSummary(summary), new RegExp(`Deferred to the next run \\(time budget\\): 2: ${personOf('expired')}, ${personOf('ends_tomorrow')}\\.`));
  assert.equal(buildAlert(summary).alert, true, 'the expired person was already due on the previous run');
});

test('a requester is ordered by when they asked and deferred as a requester: informational until the request is more than 2 days old', async () => {
  for (const [askedAt, expected] of [
    [
      '2026-12-01 06:00:00',
      [
        { person: personOf('expired'), urgent: true },
        { person: personOf('later'), urgent: false, requested: true },
        { person: personOf('ends_tomorrow'), urgent: false },
      ],
    ],
    [
      '2026-11-27 06:00:00',
      [
        { person: personOf('later'), urgent: true, requested: true },
        { person: personOf('expired'), urgent: true },
        { person: personOf('ends_tomorrow'), urgent: false },
      ],
    ],
  ] as const) {
    const db = await world();
    await db.query('UPDATE preferences SET block_request_at = $2 WHERE user_id = $1', [id(4), askedAt]);
    let now = 0;
    const build: BatchOptions['build'] = async (d, o) => {
      const built = await buildForUser(d, o);
      now += 5000;
      return built;
    };
    const summary = await runBatch(db, { ...base, build, clock: () => now, deadline: PERSON_RESERVE_MS + 1000 });
    assert.deepEqual(people(summary.saved), [personOf('fresh')], askedAt);
    assert.deepEqual(summary.deferred, expected, askedAt);
    const reason = buildAlert(summary).reasons.find((r) => r.person === personOf('later'));
    assert.match(reason?.detail ?? '', /asked for a new block/, askedAt);
    const urgent = expected.find((d) => d.person === personOf('later'))?.urgent;
    assert.equal(reason?.info, urgent ? undefined : true, askedAt);
  }
});

test('a budget that runs out between two model attempts defers that person and saves nothing for them: it is not an outage', async () => {
  const db = await world();
  const deadline = PERSON_RESERVE_MS + 1000;
  let now = 0;
  // The first answer is rejected (no tool call) and takes the rest of the budget, so the second attempt never starts.
  const slow: ModelClient = {
    async createMessage() {
      now = deadline;
      return { toolInput: null, usage: { inputTokens: 100, outputTokens: 10 }, stopReason: 'end_turn' };
    },
  };
  const before = await state(db);
  const summary = await runBatch(db, { ...base, fallbackOnly: false, model: 'stub-model', client: slow, clock: () => now, deadline });
  assert.deepEqual(summary.deferred, [
    { person: personOf('fresh'), urgent: true },
    { person: personOf('expired'), urgent: true },
    { person: personOf('ends_tomorrow'), urgent: false },
  ]);
  assert.deepEqual([summary.saved, summary.skipped, summary.failed], [[], [], []]);
  assert.equal(await state(db), before, 'no fallback block was saved for the person cut mid-generation');
  assert.equal(summary.usage.inputTokens, 100, 'the tokens of the one call still count');
});

test('--dry-run runs everything except the save and says so', async () => {
  const db = await world();
  const before = await state(db);
  const summary = await runBatch(db, { ...base, dryRun: true });
  assert.equal(summary.dryRun, true);
  assert.deepEqual(people(summary.saved), visited('ends_tomorrow', 'expired', 'fresh'));
  assert.equal(await state(db), before);
});

test('nobody due is an empty result', async () => {
  const { db, close } = await makeDb();
  closers.push(close);
  assert.deepEqual(await runBatch(db, base), {
    dryRun: false,
    saved: [],
    skipped: [],
    failed: [],
    usage: { inputTokens: 0, outputTokens: 0, estimatedUsd: 0 },
    enriched: [],
    enrichSkipped: [],
    deferred: [],
  });
});

/** A person whose live schedule is the legacy Workout 27 (no ids, slots or options), running until after TODAY. */
async function withLegacy(db: ScratchDb, name: string, n: number, profile: Record<string, unknown> | null = LEGACY_PROFILE) {
  await seedPerson(db, { name, userId: id(n), profile });
  const legacy = { ...legacySchedule(), from_date: '2026-11-20', to_date: '2026-12-17' };
  await db.query('INSERT INTO schedules (user_id, content, from_date, to_date) VALUES ($1, $2, $3, $4)', [id(n), JSON.stringify(legacy), legacy.from_date, legacy.to_date]);
}
const contentOf = async (db: Db, n: number) => JSON.parse(String((await db.query('SELECT content FROM schedules WHERE user_id = $1', [id(n)])).rows[0]?.content)) as Record<string, unknown>;

test('a due person with no blocks and a live Workout 22: legacy block 22 is recorded, then block 23 is saved', async () => {
  const { db, close } = await makeDb();
  closers.push(close);
  await seedPerson(db, { name: 'carried', userId: id(1), profile: LEGACY_PROFILE, legacy: false });
  const legacy = { ...legacySchedule(), title: 'Workout 22', from_date: '2026-11-01', to_date: '2026-11-30' };
  await db.query('INSERT INTO schedules (user_id, content, from_date, to_date) VALUES ($1, $2, $3, $4)', [id(1), JSON.stringify(legacy), legacy.from_date, legacy.to_date]);
  // Due too, with a schedule enrichment refuses (no dates): the block saved for them replaces it, so no alert.
  await seedPerson(db, { name: 'undated', userId: id(2), profile: LEGACY_PROFILE, legacy: false });
  const { from_date: _from, to_date: _to, ...undated } = legacy;
  await db.query('INSERT INTO schedules (user_id, content, from_date, to_date) VALUES ($1, $2, $3, $4)', [id(2), JSON.stringify(undated), legacy.from_date, legacy.to_date]);
  assert.deepEqual((await runBatch(db, { ...base, dryRun: true })).enrichSkipped, [], 'a dry run lists the would-be-saved block the same way');
  const summary = await runBatch(db, base);
  assert.deepEqual(summary.enrichSkipped, []);
  assert.deepEqual(
    summary.saved.filter((s) => s.person === personOf('carried')).map((s) => [s.person, s.blockNumber, s.title]),
    [[personOf('carried'), 23, 'Workout 23']],
  );
  assert.deepEqual((await db.query('SELECT number, status, source FROM blocks WHERE user_id = $1 ORDER BY number', [id(1)])).rows, [
    { number: 22, status: 'archived', source: 'legacy' },
    { number: 23, status: 'active', source: 'coach' },
  ]);
});

test('the daily run enriches a live legacy schedule before the block step, in its own write, and the next run neither writes nor reports it', async () => {
  const db = await world();
  await withLegacy(db, 'legacy', 6);
  const summary = await runBatch(db, base);
  assert.deepEqual(people(summary.saved), visited('ends_tomorrow', 'expired', 'fresh'), 'the block step is unchanged');
  assert.deepEqual(
    summary.enriched.map((e) => [e.person, e.title, e.insertedBlock]),
    [[personOf('legacy'), 'Workout 27', true]],
    'only the schedule that lacks the fields',
  );
  assert.deepEqual(summary.enrichSkipped, []);
  const content = await contentOf(db, 6);
  assert.equal(typeof content.block_id, 'number');
  assert.equal((await db.query('SELECT number FROM blocks WHERE id = $1', [content.block_id])).rows[0]?.number, 27);

  const again = await state(db);
  const second = await runBatch(db, base);
  assert.deepEqual([second.enriched, second.enrichSkipped], [[], []]);
  assert.equal(await state(db), again);
});

test('--enrich-only builds no block for anyone due, enriches every live schedule that lacks the fields, and a dry run writes nothing', async () => {
  const db = await world();
  await withLegacy(db, 'legacy', 6);
  const before = await state(db);
  const dry = await runBatch(db, { ...base, allExpired: false, enrichOnly: true, dryRun: true });
  assert.deepEqual([dry.saved, dry.skipped, dry.failed], [[], [], []]);
  assert.deepEqual(
    dry.enriched.map((e) => [e.person, e.blockId, e.insertedBlock]),
    [[personOf('legacy'), null, true]],
  );
  assert.equal(await state(db), before, 'a dry run writes nothing');

  const real = await runBatch(db, { ...base, allExpired: false, enrichOnly: true });
  assert.deepEqual([real.saved, real.skipped, real.failed], [[], [], []], 'no block, even for the people who are due');
  assert.deepEqual(
    real.enriched.map((e) => e.person),
    [personOf('legacy')],
  );
  assert.equal((await db.query('SELECT COUNT(*)::int AS n FROM blocks WHERE number = 23')).rows[0]?.n, 0);
});

test("one person's enrichment failure is listed and does not stop the others", async () => {
  const db = await world();
  await withLegacy(db, 'a_broken', 6, null);
  await withLegacy(db, 'b_legacy', 7);
  const summary = await runBatch(db, { ...base, allExpired: false, enrichOnly: true });
  assert.deepEqual(
    summary.enrichSkipped.map((e) => [e.person, e.status]),
    [[personOf('a_broken'), 'failed']],
  );
  assert.match(summary.enrichSkipped[0]?.reason ?? '', /no saved training profile/);
  assert.deepEqual(
    summary.enriched.map((e) => e.person),
    [personOf('b_legacy')],
  );
  assert.equal(typeof (await contentOf(db, 6)).block_id, 'undefined', 'the failed one is not written');
  assert.deepEqual(summary.failed, [], 'not a block failure');
});

test('a failure in the setup of enrichment (the people query) is reported and the block step still runs', async () => {
  const db = await world();
  const broken: Db = {
    query: (sql, params) => (/JOIN schedules s ON s\.user_id = au\.user_id/.test(sql) ? Promise.reject(new Error('connection lost')) : db.query(sql, params)),
    tx: (fn) => db.tx(fn),
  };
  const summary = await runBatch(broken, base);
  assert.deepEqual(people(summary.saved), visited('ends_tomorrow', 'expired', 'fresh'), 'the saved blocks are reported');
  assert.deepEqual(summary.enrichSkipped, [{ person: '', status: 'failed', reason: 'unexpected error (Error)' }]);
  assert.deepEqual(summary.enriched, []);
});

test('a fallback is reported at warn level with its cause and reason, and the model run logs attempts, stop reason and tokens', async () => {
  const db = await world();
  const down: ModelClient = {
    async createMessage() {
      throw Object.assign(new Error('boom'), { status: 500 });
    },
  };
  const logs: string[] = [];
  const warnings: string[] = [];
  const summary = await runBatch(db, {
    ...base,
    allExpired: false,
    personId: personIdOf('expired'),
    fallbackOnly: false,
    client: down,
    log: (m) => logs.push(m),
    warn: (m) => warnings.push(m),
  });
  assert.equal(summary.saved[0]?.fallbackUsed, true);
  assert.equal(warnings.length, 1);
  assert.match(warnings[0] ?? '', /^fallback used \(unavailable\): the model call failed on attempt 3 \(HTTP 500/);
  assert.ok(!logs.some((m) => m.startsWith('fallback used')), 'a fallback is not only an info line');
  assert.ok(
    logs.some((m) => /^model run: 3 attempts, last stop reason none, 0 output tokens, 0 input tokens$/.test(m)),
    logs.join('\n'),
  );
});

test('the JSON summary, the job summary, the alert and the log of a run with a failing person and a provider error carry the id prefix and the reason code, never an email, a profile note or the provider body', async () => {
  const db = await world();
  await db.query("UPDATE preferences SET remarks = 'GOAL_SENTINEL deadlift 200 kg', injury_note = 'NOTE_SENTINEL bad knee' WHERE user_id IN ($1, $2, $3)", [id(1), id(2), id(3)]);
  // The SDK's APIError: the message embeds the body, `error` is the parsed body.
  const body = { type: 'error', error: { type: 'api_error', message: 'BODY_SENTINEL internal details' } };
  const sdk: MessagesApi = {
    messages: {
      async create() {
        throw Object.assign(new Error(`500 ${JSON.stringify(body)}`), { status: 500, error: body });
      },
    },
  };
  // A real 22P02 from the database, whose message quotes the input.
  const build: BatchOptions['build'] = async (d, o) => {
    if (o.personId === personIdOf('expired')) await d.query('SELECT $1::uuid', ['expired@example.com']);
    return buildForUser(d, o);
  };
  const logs: string[] = [];
  const summary = await runBatch(db, { ...base, fallbackOnly: false, client: anthropicClient({ sdk, effort: null }), build, log: (m) => logs.push(m), warn: (m) => logs.push(m) });
  assert.deepEqual(summary.failed, [{ person: personOf('expired'), reason: 'database error 22P02 (data exception)' }]);
  assert.match(summary.skipped[0]?.reason ?? '', /HTTP 500: model API returned 500 \(api_error\)/);
  assert.match(String(summary.saved[0]?.fallbackReason), /model API returned 500 \(api_error\)/);

  const out = [JSON.stringify(summary), renderSummary(summary), JSON.stringify(buildAlert(summary)), ...logs].join('\n');
  for (const name of ['expired', 'ends_tomorrow', 'fresh']) assert.ok(out.includes(personOf(name)), name);
  assert.ok(out.includes('22P02') && out.includes('api_error'));
  for (const secret of ['@example.com', 'GOAL_SENTINEL', 'NOTE_SENTINEL', 'BODY_SENTINEL']) assert.ok(!out.includes(secret), `leaked ${secret}`);

  // On a local terminal (`detail`) the provider's own message and the full database error are logged too, never in the summary.
  const local: string[] = [];
  const detailed = await runBatch(await world(), {
    ...base,
    fallbackOnly: false,
    client: anthropicClient({ sdk, effort: null }),
    build,
    detail: true,
    log: (m) => local.push(m),
    warn: (m) => local.push(m),
  });
  assert.ok(local.includes('the model call failed, in full: BODY_SENTINEL internal details'), local.join('\n'));
  assert.ok(local.some((m) => m.startsWith(`${personOf('expired')}: in full:`) && m.includes('expired@example.com')));
  assert.ok(!JSON.stringify(detailed).includes('SENTINEL'));
});

test('a failure reason prints only the run’s own messages: anything else is its code or its type', () => {
  const cases: [name: string, error: unknown, reason: string][] = [
    ['a database error', Object.assign(new Error('invalid input syntax for type uuid: "SENTINEL"'), { code: '22P02' }), 'database error 22P02 (data exception)'],
    ['a plain system code', Object.assign(new Error('Host: SENTINEL'), { code: 'ERR_TLS_CERT_ALTNAME_INVALID' }), 'system error ERR_TLS_CERT_ALTNAME_INVALID'],
    ['a code that is not plain', Object.assign(new Error('SENTINEL'), { code: 'SENTINEL text' }), 'system error'],
    ['an error of no known kind', new TypeError('SENTINEL'), 'unexpected error (TypeError)'],
    ['not an error at all', 'SENTINEL', 'unexpected error (string)'],
    ['the run’s own error', new RunError(`"${personOf('fresh')}" has no saved training profile`), `"${personOf('fresh')}" has no saved training profile`],
    ['no valid plan', new NoValidPlanError([{ rule: 'injury', severity: 'hard', day: 0, slot: 1, detail: 'SENTINEL is tagged knee' }]), 'no valid plan (injury)'],
  ];
  const refused = (() => {
    try {
      stripTlsParams('postgres://u:SENTINEL@db.example.com:5432/postgres?sslmode=disable');
    } catch (error) {
      return error;
    }
  })();
  cases.push(['a refused database URL parameter', refused, 'db: the connection URL carries sslmode=disable: remove it, and set DATABASE_TLS=no-verify or DATABASE_CA instead']);
  for (const [name, error, reason] of cases) assert.equal(reasonOf(error), reason, name);
});

test('--all-expired refuses to start above the limit and builds nothing; at the limit it runs', async () => {
  const db = await world();
  const before = await state(db);
  await assert.rejects(
    runBatch(db, { ...base, maxUsers: 2 }),
    (e: unknown) => e instanceof RunLimitError && /3 people are due \(0 of them asked for a new block\), above COACH_MAX_USERS_PER_RUN=2/.test(e.message) && e.message.includes(personOf('expired')),
  );
  assert.equal(await state(db), before, 'nothing was saved');
  const summary = await runBatch(db, { ...base, maxUsers: 3 });
  assert.deepEqual(people(summary.saved), visited('ends_tomorrow', 'expired', 'fresh'));
  // --user is one person: the limit is about a batch
  assert.deepEqual(people((await runBatch(db, { ...base, allExpired: false, personId: personIdOf('later'), maxUsers: 1 })).saved), [personOf('later')]);
});

test('the limit comes from COACH_MAX_USERS_PER_RUN, 25 when unset, and a bad value is an error', () => {
  assert.equal(DEFAULT_MAX_USERS_PER_RUN, 25);
  assert.equal(maxUsersPerRun(undefined), 25);
  assert.equal(maxUsersPerRun(''), 25);
  assert.equal(maxUsersPerRun(' 40 '), 40);
  for (const bad of ['0', '-1', 'ten', '2.5']) assert.throws(() => maxUsersPerRun(bad), /COACH_MAX_USERS_PER_RUN/, bad);
});

test('tokens and an estimated cost are reported per person and for the run, and logged', async () => {
  const db = await world();
  const { client } = firstChoice();
  const lines: string[] = [];
  const summary = await runBatch(db, { ...base, allExpired: false, personId: personIdOf('fresh'), fallbackOnly: false, model: 'claude-sonnet-5-5', client, log: (m) => lines.push(m) });
  const saved = summary.saved[0];
  assert.deepEqual([saved?.inputTokens, saved?.outputTokens], [10, 5]);
  assert.equal(saved?.estimatedUsd, (10 * 2 + 5 * 10) / 1_000_000);
  assert.deepEqual(summary.usage, { inputTokens: 10, outputTokens: 5, estimatedUsd: (10 * 2 + 5 * 10) / 1_000_000 });
  assert.ok(
    lines.some((l) => new RegExp(`^${personOf('fresh')}: 10 input and 5 output tokens, about \\$0\\.0001`).test(l)),
    lines.join('\n'),
  );
  // a model with no known price: tokens are still reported, the cost is unknown (never zero)
  const other = await runBatch(await world(), { ...base, allExpired: false, personId: personIdOf('fresh'), fallbackOnly: false, model: 'stub-model', client: firstChoice().client });
  assert.deepEqual([other.saved[0]?.inputTokens, other.saved[0]?.estimatedUsd, other.usage.estimatedUsd], [10, null, null]);
  // no model, no cost
  const none = await runBatch(await world(), base);
  assert.deepEqual(none.usage, { inputTokens: 0, outputTokens: 0, estimatedUsd: 0 });
});

test('a block starts on the calendar day of the person: from_date and the skip rule use their zone, UTC when unset', async () => {
  const { db, close } = await makeDb();
  closers.push(close);
  await seedPerson(db, { name: 'nz', userId: id(1), schedule: { toDate: '2026-11-30' } });
  await seedPerson(db, { name: 'ny', userId: id(2), schedule: { toDate: '2026-11-30' } });
  await seedPerson(db, { name: 'unset', userId: id(3), schedule: { toDate: '2026-11-30' } });
  await db.query("UPDATE preferences SET timezone = 'Pacific/Auckland' WHERE user_id = $1", [id(1)]);
  await db.query("UPDATE preferences SET timezone = 'America/New_York' WHERE user_id = $1", [id(2)]);
  // 2026-11-30 20:00 UTC: 1 December 09:00 in Auckland, 30 November 15:00 in New York, 30 November in UTC
  const { today: _fixed, ...rest } = base;
  const summary = await runBatch(db, { ...rest, now: new Date('2026-11-30T20:00:00Z'), dryRun: true });
  const from = Object.fromEntries(summary.saved.map((s) => [s.person, [s.from_date, s.to_date]]));
  assert.deepEqual(from[personOf('nz')], ['2026-12-01', '2026-12-28'], 'Auckland is already on 1 December');
  assert.deepEqual(from[personOf('ny')], ['2026-11-30', '2026-12-27']);
  assert.deepEqual(from[personOf('unset')], ['2026-11-30', '2026-12-27'], 'unset counts as UTC');
});
