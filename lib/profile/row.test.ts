import assert from 'node:assert/strict';
import test from 'node:test';
import { asUser } from '../../db/testing/auth-stub.ts';
import { makeScratchDb } from '../../db/testing/scratch.ts';
import { EQUIPMENT_KEYS, INJURY_TAGS, rowToProfile } from './row.ts';

test('rowToProfile turns NULL columns and empty notes into null and drops unknown equipment keys', () => {
  const empty = rowToProfile({});
  assert.deepEqual(empty, {
    experience: null,
    goal: null,
    days_min: null,
    days_max: null,
    session_minutes: null,
    equipment: null,
    avoid_equipment: null,
    injuries: null,
    injury_note: null,
    avoid_note: null,
    favourites_note: null,
    remarks: null,
  });
  const row = rowToProfile({
    equipment_json: JSON.stringify(['dumbbells', 'retired_gizmo', 7]),
    remarks: '',
    avoid_note: '  ',
  });
  assert.deepEqual(row.equipment, ['dumbbells']);
  assert.equal(row.remarks, null);
  assert.equal(row.avoid_note, null, 'whitespace-only notes read back as null, like save_profile stores them');
});

test('rowToProfile tolerates malformed JSON columns', () => {
  assert.equal(rowToProfile({ equipment_json: 'not json' }).equipment, null);
  assert.equal(rowToProfile({ equipment_json: '{"a":1}' }).equipment, null);
});

test('rowToProfile keeps known injury tags and equipment keys only', () => {
  const p = rowToProfile({ injuries_json: JSON.stringify(['knee', 'spleen']), avoid_equipment_json: JSON.stringify(['barbell', 'jetpack']) });
  assert.deepEqual(p.injuries, ['knee']);
  assert.deepEqual(p.avoid_equipment, ['barbell']);
  assert.ok(INJURY_TAGS.includes('knee') && EQUIPMENT_KEYS.includes('barbell'));
});

// The profile columns of `preferences`, in the order `save_profile()` writes them (db/migrations/003_profile.sql).
const COLUMN_NAMES = [
  'experience',
  'goal',
  'days_min',
  'days_max',
  'session_minutes',
  'equipment_json',
  'avoid_equipment_json',
  'injuries_json',
  'injury_note',
  'avoid_note',
  'favourites_note',
  'remarks',
  'equipment_catalog_size',
];

test('COLUMN_NAMES are real columns of preferences, and a profile saved by save_profile reads back unchanged', async () => {
  const db = await makeScratchDb();
  try {
    const cols = (await db.query("select column_name from information_schema.columns where table_name = 'preferences'")).rows.map((r) => r.column_name);
    for (const c of COLUMN_NAMES) assert.ok(cols.includes(c), `preferences has no column ${c}`);

    const id = '00000000-0000-4000-8000-0000000000a1';
    await db.query("insert into allowed_users (name, email, user_id) values ('Rt', 'rt@example.com', $1)", [id]);
    const profile = {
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
    };
    const saved = await asUser(db, id, (c) => c.query("select public.save_profile('submit', $1::jsonb) as r", [JSON.stringify(profile)]));
    assert.deepEqual(saved.rows[0]?.r, { ok: true });
    const row = (await db.query('select * from preferences where user_id = $1', [id])).rows[0];
    assert.ok(row);
    assert.deepEqual(rowToProfile(row), profile);
  } finally {
    await db.close();
  }
});
