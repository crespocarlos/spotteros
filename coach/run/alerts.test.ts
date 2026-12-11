import assert from 'node:assert/strict';
import { test } from 'node:test';
import { makeScratchDb } from '../../db/testing/scratch.ts';
import { personIdOf, personOf } from '../test-seed.ts';
import { ALERT_TITLE, buildAlert, clean, cleanPerson, onboardedWithoutSchedule, renderSummary, unknownZones } from './alerts.ts';
import type { Summary } from './batch.ts';

type Saved = Summary['saved'][number];

const ANA = personOf('ana');
const BIA = personOf('bia');
const BO = personOf('bo');
const CY = personOf('cy');
const CRIS = personOf('cris');
const DANI = personOf('dani');

const saved = (over: Partial<Saved> = {}): Saved => ({
  person: ANA,
  blockNumber: 24,
  title: 'Workout 24',
  phase: 'volume',
  from_date: '2026-12-01',
  to_date: '2026-12-28',
  mode: 'model',
  model: 'claude-test',
  attempts: 1,
  fallbackUsed: false,
  fallbackReason: null,
  fallbackCause: null,
  warnings: [],
  unreachable: 0,
  inputTokens: 1000,
  outputTokens: 500,
  estimatedUsd: 0.0123,
  ...over,
});
const summary = (over: Partial<Summary> = {}): Summary => ({
  dryRun: false,
  saved: [],
  skipped: [],
  failed: [],
  usage: { inputTokens: 1000, outputTokens: 500, estimatedUsd: 0.0123 },
  enriched: [],
  enrichSkipped: [],
  deferred: [],
  ...over,
});

test('enrichment is listed in the summary; an enriched schedule never alerts', () => {
  const s = summary({ enriched: [{ person: ANA, title: 'Workout 27', blockId: 9, insertedBlock: true, unresolved: 1 }] });
  const alert = buildAlert(s, { noSchedule: [] });
  assert.equal(alert.alert, false);
  assert.deepEqual(alert.reasons, []);
  const md = renderSummary(s);
  assert.match(md, /### Live schedules enriched/);
  assert.match(md, new RegExp(`${ANA}: Workout 27, a legacy block row added; 1 name without an id`));
  assert.match(md, /Nothing needs attention\./);
});

test('a refused or failed enrichment alerts with the short id and a cleaned reason; a failed step alerts without one', () => {
  const s = summary({
    enrichSkipped: [
      { person: BO, status: 'refused', reason: 'the saved schedule has no dates' },
      { person: CY, status: 'failed', reason: 'boom `x` @someone https://evil.example/x' },
      { person: '', status: 'failed', reason: 'connection refused' },
    ],
  });
  const alert = buildAlert(s, { noSchedule: [] });
  assert.equal(alert.alert, true);
  assert.deepEqual(
    alert.reasons.map((r) => [r.kind, r.person, r.detail]),
    [
      ['not_enriched', BO, 'refused: the saved schedule has no dates'],
      ['not_enriched', CY, 'failed: boom x someone link removed'],
      ['not_enriched', '', 'connection refused'],
    ],
  );
  assert.match(alert.body, new RegExp(`- ${BO} has a live schedule that was not enriched .*: refused: the saved schedule has no dates`));
  assert.match(alert.body, /- the enrichment of live schedules did not run: connection refused/);
  const md = renderSummary(s);
  assert.match(md, new RegExp(`${BO}: not enriched \\(refused\\): the saved schedule has no dates`));
  assert.match(md, /everyone: not enriched \(failed\): connection refused/);
  assert.match(md, /### Needs attention/);
});

test('a clean run does not alert, and the summary says so', () => {
  const s = summary({ saved: [saved()] });
  const alert = buildAlert(s, { noSchedule: [] });
  assert.equal(alert.alert, false);
  assert.deepEqual(alert.reasons, []);
  assert.match(renderSummary(s), /1 saved, 0 skipped, 0 failed/);
  assert.match(renderSummary(s), /Nothing needs attention/);
  assert.match(renderSummary(s), new RegExp(`\\| ${ANA} \\| 24 \\| volume \\| 2026-12-01 \\| 2026-12-28 \\| model \\| 1000/500 \\| \\$0\\.0123 \\|`));
});

test('a failed person, a skipped person, a model run that fell back and an onboarded person with no schedule each alert, with who and why', () => {
  const s = summary({
    saved: [saved({ person: BIA, fallbackUsed: true, fallbackReason: 'the answer was not valid JSON', fallbackCause: 'rejected' })],
    skipped: [{ person: CRIS, reason: 'the model is unavailable (HTTP 529); the current block runs until 2026-12-03' }],
    failed: [{ person: ANA, reason: 'the profile is incomplete; missing: goal' }],
  });
  const alert = buildAlert(s, { noSchedule: [DANI], runUrl: 'https://github.com/o/r/actions/runs/42' });
  assert.equal(alert.alert, true);
  assert.equal(alert.title, ALERT_TITLE);
  assert.deepEqual(
    alert.reasons.map((r) => [r.kind, r.person]),
    [
      ['failed', ANA],
      ['skipped', CRIS],
      ['fallback', BIA],
      ['no_schedule', DANI],
    ],
  );
  assert.deepEqual(alert.counts, { saved: 1, skipped: 1, failed: 1, deferred: 0, fallback: 1, noSchedule: 1 });
  assert.match(alert.body, new RegExp(`${ANA} failed: no block was saved: the profile is incomplete; missing: goal`));
  assert.match(alert.body, new RegExp(`${CRIS} skipped`));
  assert.match(alert.body, new RegExp(`${BIA} got a fallback plan .*: the answer was not valid JSON`));
  assert.match(alert.body, new RegExp(`${DANI} is onboarded but has no schedule`));
  assert.match(alert.body, /Run: https:\/\/github\.com\/o\/r\/actions\/runs\/42/);
  assert.match(renderSummary(s, { noSchedule: [DANI] }), /### Needs attention/);
});

test('a fallback that was asked for (--fallback-only) is not a problem; a dry run says so', () => {
  const asked = summary({ saved: [saved({ mode: 'fallback-only', model: null, fallbackUsed: true, fallbackReason: 'requested with --fallback-only' })] });
  assert.equal(buildAlert(asked).alert, false);
  assert.match(renderSummary(asked), /fallback \(asked for\)/);
  assert.doesNotMatch(renderSummary(asked), /No model: fallback-only/, 'the banner only when the run says it planned without a model');
  const noKeyMode = renderSummary(asked, { fallbackOnly: true });
  assert.match(noKeyMode, /^## Training block run\n\n> \[!WARNING\]\n> No model: fallback-only \(`COACH_FALLBACK_ONLY` or `--fallback-only`\)/);
  assert.match(noKeyMode, /no day briefs, no block note.*set the `COACH_API_KEY` secret and remove `COACH_FALLBACK_ONLY`/);
  assert.equal(buildAlert(asked, { fallbackOnly: true }).alert, false, 'the mode alone never opens the issue');
  const dry = buildAlert(summary({ dryRun: true, failed: [{ person: ANA, reason: 'x' }] }));
  assert.equal(dry.dryRun, true);
  assert.match(dry.body, /a dry run, nothing was saved/);
});

test('a run that died before it had a summary alerts with the cleaned reason', () => {
  const alert = buildAlert(null, { runError: '12 people are due, above COACH_MAX_USERS_PER_RUN=10: nothing was built' });
  assert.equal(alert.alert, true);
  assert.deepEqual(
    alert.reasons.map((r) => r.kind),
    ['run_failed'],
  );
  assert.match(alert.body, /the run itself failed: 12 people are due/);
  assert.match(renderSummary(null, { runError: 'x' }), /stopped before it had a summary/);
});

test('text from a database error, the model or a person is made safe for a public issue: no backticks, mentions, links, emails, tags or newlines, and a length cap', () => {
  const nasty = 'duplicate key for ana@example.com\n```\n@octocat please see https://evil.example/x?a=1 <script>alert(1)</script> [click](javascript:x) | | *bold* # heading'.concat(
    String.fromCharCode(0x2028),
    'and more',
    ' x'.repeat(400),
  );
  const cleaned = clean(nasty);
  assert.ok(cleaned.length <= 240, String(cleaned.length));
  for (const bad of ['`', '@', '\n', '<', '>', '[', ']', '|', '*', 'https://', 'ana@example.com', 'octocat please see https']) {
    if (bad === 'octocat please see https') continue;
    assert.ok(!cleaned.includes(bad), `still has ${JSON.stringify(bad)}`);
  }
  assert.ok(!/[\n\r]/.test(cleaned) && !cleaned.includes(String.fromCharCode(0x2028)));
  assert.match(cleaned, /^duplicate key for address removed octocat please see link removed/);
  const alert = buildAlert(summary({ failed: [{ person: ANA, reason: nasty }], skipped: [{ person: BIA, reason: '@everyone `rm -rf`' }] }));
  assert.ok(!/[`@<>]/.test(alert.body.replace(/\bRun: .*/, '')), alert.body);
  assert.ok(!alert.body.includes('example.com'));
  for (const r of alert.reasons) assert.ok(r.detail.length <= 240);
});

test('a person is reduced to at most 8 lowercase hex digits, and an email never appears', () => {
  assert.equal(cleanPerson('AB12-cd34'), 'ab12cd34');
  assert.equal(cleanPerson('ana`@x.com\n'), 'aac');
  assert.equal(cleanPerson('0123456789abcdef'), '01234567');
  const alert = buildAlert(summary({ failed: [{ person: 'ana@example.com', reason: 'boom' }] }));
  assert.ok(!alert.body.includes('@'));
  assert.ok(!alert.body.includes('example.com'));
});

test('a long list is cut at fifty and says how many more', () => {
  const failed = Array.from({ length: 60 }, (_, i) => ({ person: personOf(`p${i}`), reason: 'boom' }));
  const alert = buildAlert(summary({ failed }));
  assert.equal(alert.reasons.length, 60);
  assert.match(alert.body, /and 10 more/);
  assert.equal(alert.body.split('\n').filter((l) => /^- [0-9a-f]{8} /.test(l)).length, 50);
});

test('a run URL that is not a plain https path is left out', () => {
  assert.ok(!buildAlert(summary({ failed: [{ person: ANA, reason: 'x' }] }), { runUrl: 'javascript:alert(1)' }).body.includes('Run:'));
  assert.ok(!buildAlert(summary({ failed: [{ person: ANA, reason: 'x' }] }), { runUrl: 'https://x.test/a b`c' }).body.includes('Run:'));
});

test('www links, bare host/path text, bidi and zero-width characters are removed, and the cut never splits a surrogate pair', () => {
  const out = clean('see www.evil.com now evil.example/x and ok\u202Ey\u200Bz');
  assert.ok(!/www\.|evil/.test(out), out);
  assert.ok(!/[\u202E\u200B]/.test(out), out);
  const cut = clean(`${'a'.repeat(238)}\u{1F600}bbb`);
  assert.ok(!/[\ud800-\udbff]…$/.test(cut) && !/[\ud800-\udbff](?![\udc00-\udfff])/.test(cut), JSON.stringify(cut));
  assert.equal(Array.from(clean('\u{1F600}'.repeat(300))).length, 240);
});

test('a person skipped because the model is down alerts only when the live block ends within 2 days', () => {
  const calm = buildAlert(summary({ skipped: [{ person: CRIS, reason: 'the model is unavailable', urgent: false }] }));
  assert.equal(calm.alert, false);
  assert.equal(calm.reasons.length, 1);
  const soon = buildAlert(summary({ skipped: [{ person: CRIS, reason: 'the model is unavailable', urgent: true }] }));
  assert.equal(soon.alert, true);
  const mixed = buildAlert(summary({ skipped: [{ person: CRIS, reason: 'x', urgent: false }], failed: [{ person: ANA, reason: 'boom' }] }));
  assert.equal(mixed.alert, true);
  assert.match(mixed.body, new RegExp(`${CRIS} skipped`));
});

test('a person deferred by the time budget alerts only when they were already due on the previous run', () => {
  const first = buildAlert(summary({ deferred: [{ person: CRIS, urgent: false }] }));
  assert.equal(first.alert, false, 'a first deferral: the block runs past today');
  assert.deepEqual(
    first.reasons.map((r) => [r.kind, r.person, r.info]),
    [['deferred', CRIS, true]],
  );
  const again = buildAlert(
    summary({
      deferred: [
        { person: CRIS, urgent: false },
        { person: DANI, urgent: true },
      ],
    }),
  );
  assert.equal(again.alert, true);
  assert.match(again.body, new RegExp(`${DANI} was deferred to the next run: the time budget ran out before them: .*already due on the previous run`));
  assert.match(again.body, /Deferred: 2\./);
  const asked = buildAlert(
    summary({
      deferred: [
        { person: CRIS, urgent: false, requested: true },
        { person: DANI, urgent: true, requested: true },
      ],
    }),
  );
  assert.deepEqual(
    asked.reasons.map((r) => [r.person, r.info]),
    [
      [CRIS, true],
      [DANI, undefined],
    ],
  );
  assert.match(asked.body, new RegExp(`${DANI} was deferred to the next run: .*asked for a new block more than 2 days ago`));
});

test('the body links the model-down runbook with the full repository URL, and a URL that is not a plain path is dropped', () => {
  const url = 'https://github.com/o/r/blob/main/docs/runbooks/model-down.md';
  assert.match(buildAlert(summary({ failed: [{ person: ANA, reason: 'x' }] }), { runbookUrl: url }).body, new RegExp(`What to do: ${url.replace(/\./g, '\\.')} has`));
  assert.ok(!buildAlert(summary({ failed: [{ person: ANA, reason: 'x' }] }), { runbookUrl: 'javascript:x' }).body.includes('javascript'));
});

test('a stored time zone the runtime rejects alerts as an unknown time zone; known zones and unset ones do not', async () => {
  const db = await makeScratchDb();
  try {
    for (const [name, tz] of [
      ['ok-zone', 'America/Sao_Paulo'],
      ['no-zone', null],
      ['bad-zone', 'Mars/Olympus'],
    ] as const) {
      const id = (await db.query('select gen_random_uuid() as id')).rows[0]?.id as string;
      await db.query('insert into allowed_users (id, name, email, user_id) values ($1, $2, $3, $4)', [personIdOf(name), name, `${name}@example.test`, id]);
      await db.query('insert into preferences (user_id, onboarding_complete, timezone) values ($1, 1, $2)', [id, tz]);
    }
    const bad = await unknownZones(db);
    assert.deepEqual(bad, [personOf('bad-zone')]);
    const alert = buildAlert(summary(), { badZones: bad });
    assert.equal(alert.alert, true);
    assert.match(alert.body, new RegExp(`${personOf('bad-zone')} has a stored time zone this server does not know`));
  } finally {
    await db.close();
  }
});

test('the alert and the summary name people only by their 8-hex short id: never a name, an email or the old name-derived handle', async () => {
  const db = await makeScratchDb();
  try {
    const people = [
      { name: 'Zelda Quimby', email: 'zelda.quimby@example.com', handle: 'zelda-quimby', timezone: null },
      { name: 'Ogden Fairweather', email: 'ogden.fairweather@example.com', handle: 'ogden-fairweather', timezone: null },
      { name: 'Priya Nakamura', email: 'priya.nakamura@example.com', handle: 'priya-nakamura', timezone: null },
      { name: 'Quentin Abbott', email: 'quentin.abbott@example.com', handle: 'quentin-abbott', timezone: 'Mars/Olympus' },
      { name: 'Rosalind Tuck', email: 'rosalind.tuck@example.com', handle: 'rosalind-tuck', timezone: null },
    ];
    for (const p of people) {
      const userId = (await db.query('select gen_random_uuid() as id')).rows[0]?.id as string;
      await db.query('insert into allowed_users (id, name, email, user_id) values ($1, $2, $3, $4)', [personIdOf(p.name), p.name, p.email, userId]);
      await db.query('insert into preferences (user_id, onboarding_complete, timezone) values ($1, 1, $2)', [userId, p.timezone]);
    }
    const zelda = personOf('Zelda Quimby');
    const ogden = personOf('Ogden Fairweather');
    const priya = personOf('Priya Nakamura');
    const quentin = personOf('Quentin Abbott');
    const rosalind = personOf('Rosalind Tuck');
    const noSchedule = await onboardedWithoutSchedule(db);
    const badZones = await unknownZones(db);
    assert.deepEqual(badZones, [quentin]);
    assert.ok(noSchedule.includes(rosalind));

    const s = summary({
      failed: [{ person: zelda, reason: 'boom' }],
      skipped: [{ person: ogden, reason: 'the model is unavailable', urgent: true }],
      saved: [saved({ person: priya, fallbackUsed: true, fallbackReason: 'the answer was not valid JSON', fallbackCause: 'rejected' })],
      enrichSkipped: [{ person: rosalind, status: 'failed', reason: 'boom' }],
    });
    const alert = buildAlert(s, { noSchedule, badZones });
    const out = `${JSON.stringify(alert)}\n${renderSummary(s, { noSchedule, badZones })}`;

    for (const p of people) {
      for (const secret of [p.name, p.name.split(' ')[0] ?? '', p.email, p.handle]) assert.ok(!out.includes(secret), `leaked ${secret}`);
      assert.match(out, new RegExp(`\\b${personOf(p.name)}\\b`));
    }
    assert.deepEqual(new Set(alert.reasons.map((r) => r.person)), new Set([zelda, ogden, priya, quentin, rosalind, ...noSchedule]));
    for (const r of alert.reasons) assert.match(r.person, /^[0-9a-f]{8}$/);
  } finally {
    await db.close();
  }
});
