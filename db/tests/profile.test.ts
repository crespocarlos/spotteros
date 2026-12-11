// validate_profile and save_profile. The expectations in fixtures/profile-cases.json were recorded
// from the JavaScript validator that this SQL replaced, run over the same inputs: the
// original test cases, then a seeded set of mutated profiles.

import assert from 'node:assert/strict';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { loadEquipment } from '../../lib/catalog/load.ts';
import { BASELINE } from '../baseline.ts';
import { insertBlock, keys, nextInstanceMigration, syncSql } from '../gen-equipment-migration.ts';
import { INSTANCE_DIR } from '../migration-files.ts';
import { asAnon, asNobody, asUser } from '../testing/auth-stub.ts';
import type { Row, ScratchDb } from '../testing/scratch.ts';
import { makeRlsDb, person, uid } from './fixtures.ts';

const FIXTURE = JSON.parse(readFileSync(join(import.meta.dirname, 'fixtures/profile-cases.json'), 'utf8'));
const MAX_BODY_BYTES = FIXTURE.maxBodyBytes;
// The deployment's list: the database below applies its instance/migrations/ too.
const EQUIPMENT_KEYS = loadEquipment().map((e) => e.key);

const valid = () => ({
  experience: 'intermediate',
  goal: 'powerbuilding',
  days_min: 3,
  days_max: 4,
  session_minutes: 60,
  equipment: ['dumbbells', 'barbell', 'adjustable_bench'],
  avoid_equipment: ['barbell'],
  injuries: ['shoulder'],
  injury_note: 'left shoulder',
  avoid_note: 'push-ups',
  favourites_note: null,
  remarks: null,
});

let db: ScratchDb;
test.before(async () => {
  db = await makeRlsDb(INSTANCE_DIR);
});
test.after(async () => {
  await db.close();
});

/** Run the SQL validator on the JSON text of an input. */
const validate = async (input: unknown): Promise<Row> => {
  const text = JSON.stringify(input) ?? 'null';
  return (await db.query('select public.validate_profile($1::jsonb) as r', [text])).rows[0]?.r;
};

/** The recorded verdict: { ok: true, profile } or { ok: false, errors }. */
function assertVerdict(sql: Row, expected: Row, label: string): void {
  assert.equal(sql.ok, expected.ok, `${label}: ok (sql ${JSON.stringify(sql)}, expected ${JSON.stringify(expected)})`);
  if (expected.ok) assert.deepEqual(sql.profile, expected.profile, `${label}: profile`);
  else assert.deepEqual(sql.errors, expected.errors, `${label}: errors`);
}

const recorded = (label: string): Row => {
  const c = FIXTURE.cases.find((x: Row) => x.label === label);
  assert.ok(c, `no recorded case "${label}"`);
  return c;
};

const catalog = async (on: ScratchDb): Promise<string[]> => (await on.query('select key from equipment_catalog order by key')).rows.map((r) => r.key);

test("the equipment catalog table equals the equipment list (data/equipment.json with the deployment's instance/equipment.json)", async () => {
  assert.deepEqual(await catalog(db), [...EQUIPMENT_KEYS].sort());
  assert.equal(new Set(EQUIPMENT_KEYS).size, EQUIPMENT_KEYS.length, 'no duplicate keys');
  assert.equal(nextInstanceMigration(), null, 'the syncs of instance/migrations/ are up to date (after an overlay edit or a template sync: run gen-equipment-migration --next)');
});

test("a deployment's sync is the whole merged list, follows the template's latest, and a later template sync asks for a new one", async () => {
  const dir = mkdtempSync(join(tmpdir(), 'equipment-template-'));
  copyFileSync(join(import.meta.dirname, '..', 'migrations', BASELINE), join(dir, BASELINE));
  const instanceDir = join(mkdtempSync(join(tmpdir(), 'equipment-instance-')), 'migrations');
  const ours = [...keys(), 'climbing_wall'];
  assert.equal(nextInstanceMigration([...keys()].reverse(), dir, instanceDir), null, 'an overlay that only relabels needs no sync');
  const first = nextInstanceMigration(ours, dir, instanceDir);
  assert.ok(first);
  assert.equal(first.name, '001_equipment_catalog.sql', "the deployment's own sequence");
  assert.match(first.sql, /after 000_schema_v1\.sql\./);
  mkdirSync(instanceDir);
  writeFileSync(join(instanceDir, first.name), first.sql);
  assert.equal(nextInstanceMigration(ours, dir, instanceDir), null, 'written once');
  writeFileSync(join(dir, '020_equipment_catalog.sql'), syncSql());
  const second = nextInstanceMigration(ours, dir, instanceDir);
  assert.ok(second, 'the template sync asks for a new one');
  assert.equal(second.name, '002_equipment_catalog.sql');
  assert.match(second.sql, /after 020_equipment_catalog\.sql\./);
  // A database that applied ours before the template's: the template's deletes our key, the new sync adds it back.
  const copy = await makeRlsDb();
  try {
    await copy.query(first.sql);
    await copy.query(syncSql());
    assert.ok(!(await catalog(copy)).includes('climbing_wall'));
    await copy.query(second.sql);
    assert.deepEqual(await catalog(copy), [...ours].sort());
  } finally {
    await copy.close();
  }
});

test("the generator's output seeds exactly the catalog, and its sync migration is idempotent", async () => {
  const fresh = await makeRlsDb();
  try {
    await fresh.query('delete from equipment_catalog');
    await fresh.query(insertBlock());
    assert.deepEqual(
      (await fresh.query('select key from equipment_catalog order by key')).rows.map((r) => r.key),
      [...keys()].sort(),
    );
    await fresh.query("insert into equipment_catalog values ('retired_gizmo')");
    await fresh.query(syncSql());
    await fresh.query(syncSql());
    assert.equal((await fresh.query('select count(*)::int as n from equipment_catalog')).rows[0]?.n, keys().length);
  } finally {
    await fresh.close();
  }
});

test('a valid profile is accepted unchanged', async () => {
  const c = recorded('valid');
  assert.equal(c.expected.ok, true);
  assert.deepEqual(c.expected.profile, c.input);
  assertVerdict(await validate(c.input), c.expected, 'valid');
});

test('optional fields default to empty lists and null notes; blank notes become null', async () => {
  const essentials = recorded('essentials only');
  const r = await validate(essentials.input);
  assertVerdict(r, essentials.expected, 'essentials only');
  assert.deepEqual(r.profile.avoid_equipment, []);
  assert.equal(r.profile.remarks, null);
  const blank = recorded('blank note');
  assertVerdict(await validate(blank.input), blank.expected, 'blank note');
  assert.equal((await validate(blank.input)).profile.remarks, null);
});

test('every recorded rejected case is rejected with the recorded field errors', async () => {
  const rejected = FIXTURE.cases.filter((c: Row) => c.label.startsWith('rejected: '));
  assert.ok(rejected.length >= 20);
  for (const c of rejected) {
    assert.equal(c.expected.ok, false, `${c.label}: recorded as rejected`);
    assertVerdict(await validate(c.input), c.expected, c.label);
  }
});

test('accepted edge cases: equal days, 500 characters, 500 emoji, exact-boundary text', async () => {
  const edges = FIXTURE.cases.filter((c: Row) => c.label.startsWith('edge: '));
  assert.ok(edges.length >= 8);
  for (const c of edges) assertVerdict(await validate(c.input), c.expected, c.label);
});

test('non-objects are rejected with the recorded message', async () => {
  const nonObjects = FIXTURE.cases.filter((c: Row) => c.label.startsWith('non-object: '));
  assert.equal(nonObjects.length, 5);
  for (const c of nonObjects) assertVerdict(await validate(c.input), c.expected, c.label);
  assert.deepEqual((await validate(null)).errors, { profile: 'must be an object' });
});

test('a body over 8 KB is rejected with the same message, and the size is measured compactly', async () => {
  const over = recorded('oversize');
  const r = await validate(over.input);
  assertVerdict(r, over.expected, 'oversize');
  assert.deepEqual(r.errors, { profile: `must be at most ${MAX_BODY_BYTES} bytes` });
  // The boundary: JSON.stringify length exactly at, then one over, the cap.
  for (const delta of [-1, 0, 1]) {
    const c = recorded(`size boundary ${delta}`);
    assert.equal(Buffer.byteLength(JSON.stringify(c.input)), MAX_BODY_BYTES + delta);
    const sql = await validate(c.input);
    assertVerdict(sql, c.expected, `delta ${delta}`);
    assert.equal('profile' in (sql.errors ?? {}), delta > 0, `delta ${delta}`);
  }
  const nested = await db.query('select public.jsonb_compact_bytes($1::jsonb) as n', [JSON.stringify({ a: [1, 'é', { b: null }], 'k y': true })]);
  assert.equal(Number(nested.rows[0]?.n), Buffer.byteLength(JSON.stringify({ a: [1, 'é', { b: null }], 'k y': true })));
});

// The mutations are recorded as patches over a valid profile ({"$delete": true} removes the key).
test('1500 mutated profiles: the recorded verdict and messages', async () => {
  const base = recorded('valid').input;
  assert.equal(FIXTURE.fuzz.length, 1500);
  for (const [i, [patch, expected]] of FIXTURE.fuzz.entries()) {
    const input = { ...base };
    for (const [k, v] of Object.entries(patch)) {
      if (v !== null && typeof v === 'object' && !Array.isArray(v) && (v as { $delete?: unknown }).$delete === true) delete input[k];
      else input[k] = v;
    }
    assertVerdict(await validate(input), expected, `case ${i}: ${JSON.stringify(patch)}`);
  }
});

// ---------- save_profile ----------

const ME = 1;
let me: string;
test('setup: an enrolled, bound person', async () => {
  me = await person(db, ME);
});

const save = (user: string, mode: string, profile: unknown) =>
  asUser(db, user, (c) => c.query('select public.save_profile($1, $2::jsonb) as r', [mode, JSON.stringify(profile)])).then((r) => r.rows[0]?.r);
const prefs = async (id: string): Promise<Row | null> => (await db.query('select * from preferences where user_id = $1', [id])).rows[0] ?? null;
const prefsRow = async (id: string): Promise<Row> => {
  const row = await prefs(id);
  assert.ok(row, 'the person has a preferences row');
  return row;
};

const stripTimes = ({ submitted_at: _submittedAt, updated_at: _updatedAt, user_id: _userId, ...rest }: Row): Row => rest;

/** The columns recorded from the JavaScript write for the valid profile and a mode. */
const recordedRow = (mode: string): Row => {
  // save_profile never writes the time zone, the weight unit or a request for a new block (set_timezone, set_weight_unit
  // and request_new_block own them): they keep their defaults.
  const row = { ...FIXTURE.columnsWritten[mode], timezone: null, weight_unit: 'kg', block_request_at: null, block_request_reason: null };
  if (row.equipment_catalog_size === '$catalog') row.equipment_catalog_size = EQUIPMENT_KEYS.length;
  return row;
};

test('submit writes the recorded columns and starts the holding timer', async () => {
  const r = await save(me, 'submit', valid());
  assert.deepEqual(r, { ok: true });
  const row = await prefsRow(me);
  assert.equal(row.user_id, me);
  assert.equal(row.onboarding_complete, 1);
  assert.match(row.submitted_at, /^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d$/);
  assert.equal(row.equipment_catalog_size, EQUIPMENT_KEYS.length);
  assert.equal(row.equipment_json, JSON.stringify(valid().equipment), 'compact JSON, like JSON.stringify');
  assert.deepEqual(stripTimes(row), recordedRow('submit'));
});

test('an invalid profile writes nothing and returns the field errors', async () => {
  const person2 = await person(db, 20);
  const r = await save(person2, 'submit', { ...valid(), goal: 'bulk', equipment: [] });
  assert.equal(r.ok, false);
  assert.equal(r.error, 'invalid_profile');
  assert.deepEqual(r.fields, {
    goal: 'must be one of powerbuilding, hypertrophy, strength, fat_loss, maintenance, general_fitness',
    equipment: 'pick at least one',
    avoid_equipment: '"barbell" is not in equipment',
  });
  assert.equal(await prefs(person2), null);
});

test('submit again updates the same row; update keeps submitted_at; both reset nothing else', async () => {
  await db.query("update preferences set submitted_at = '2026-01-01 00:00:00', resubmit_count = 1 where user_id = $1", [me]);
  assert.deepEqual(await save(me, 'update', { ...valid(), goal: 'strength' }), { ok: true });
  let row = await prefsRow(me);
  assert.equal(row.goal, 'strength');
  assert.equal(row.submitted_at, '2026-01-01 00:00:00', 'update keeps an existing submitted_at');
  assert.equal(row.resubmit_count, 1);
  assert.deepEqual(await save(me, 'submit', valid()), { ok: true });
  row = await prefsRow(me);
  assert.notEqual(row.submitted_at, '2026-01-01 00:00:00', 'submit starts the timer again');
  assert.equal(row.resubmit_count, 1);
  assert.equal((await db.query('select count(*)::int as n from preferences where user_id = $1', [me])).rows[0]?.n, 1);
});

test('update without a row creates one for the person in allowed_users, and fills a missing submitted_at', async () => {
  const p = await person(db, 21);
  assert.deepEqual(await save(p, 'update', valid()), { ok: true });
  const row = await prefsRow(p);
  assert.equal(row.user_id, p);
  assert.match(row.submitted_at, /^\d{4}/);
  assert.equal(row.onboarding_complete, 1);
});

test('resubmit updates an existing row, refreshes submitted_at, caps resubmit_count at 1, and 404s without a row', async () => {
  const p = await person(db, 22);
  assert.deepEqual(await save(p, 'resubmit', valid()), { ok: false, error: 'not_found' });
  assert.equal(await prefs(p), null, 'resubmit never creates a row');
  await db.query("insert into preferences (user_id, submitted_at, resubmit_count) values ($1, '2026-01-01 00:00:00', 0)", [p]);
  assert.deepEqual(await save(p, 'resubmit', valid()), { ok: true });
  let row = await prefsRow(p);
  assert.equal(row.resubmit_count, 1);
  assert.notEqual(row.submitted_at, '2026-01-01 00:00:00');
  await save(p, 'resubmit', valid());
  assert.equal((await prefsRow(p)).resubmit_count, 1, 'capped at 1');
  row = await prefsRow(p);
  assert.deepEqual(stripTimes(row), recordedRow('resubmit'));
});

test('an unknown mode, a person who is not on the list, and a removed person are refused and write nothing', async () => {
  const p = await person(db, 23);
  assert.deepEqual(await save(p, 'delete', valid()), { ok: false, error: 'invalid_mode' });
  assert.deepEqual(await save(uid(950), 'submit', valid()), { ok: false, error: 'not_enrolled' });
  const gone = await person(db, 24, { removed: true });
  assert.deepEqual(await save(gone, 'submit', valid()), { ok: false, error: 'removed' });
  for (const id of [p, uid(950), gone]) assert.equal(await prefs(id), null);
});

test('without a signed-in subject and as anon, save_profile is refused', async () => {
  await assert.rejects(
    asNobody(db, (c) => c.query("select public.save_profile('submit', $1::jsonb)", [JSON.stringify(valid())])),
    /not signed in/,
  );
  await assert.rejects(
    asAnon(db, (c) => c.query("select public.save_profile('submit', $1::jsonb)", [JSON.stringify(valid())])),
    /permission denied/,
  );
});

test('the helpers are not callable by a person', async () => {
  for (const call of ["public.validate_profile('{}'::jsonb)", "public.jsonb_compact_bytes('{}'::jsonb)", "public.profile_whole('1'::jsonb)"]) {
    await assert.rejects(
      asUser(db, me, (c) => c.query(`select ${call}`)),
      /permission denied/,
      call,
    );
  }
});
