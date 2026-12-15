import assert from 'node:assert/strict';
import { copyFileSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { DEFAULT_DIR, migrate, runMigrations } from '../migrate.ts';
import { BASELINE } from '../migration-files.ts';
import type { ScratchDb } from '../testing/scratch.ts';
import { makeScratchDb } from '../testing/scratch.ts';

// Every migration file, in the order the runner applies them.
const MIGRATIONS = readdirSync(DEFAULT_DIR)
  .filter((f) => f.endsWith('.sql'))
  .sort();

let db: ScratchDb;
test.before(async () => {
  db = await makeScratchDb();
});
test.after(() => db.close());

test('every user_id, previous_user_id and allowed_users.user_id column is uuid, and no id column is text', async () => {
  const { rows } = await db.query(
    `SELECT table_name, column_name, data_type FROM information_schema.columns
     WHERE table_schema = 'public' AND column_name IN ('user_id', 'previous_user_id')`,
  );
  // allowed_users (2) + sessions, schedules, schedule_history, preferences, blocks, session_notes, session_sets, exercise_feedback, exercise_exclusions, schedule_swaps, invite_attempts and client_errors (the last two are not in the table list of enrollment(), see NOT_REMAPPED)
  assert.equal(rows.length, 14);
  for (const r of rows) assert.equal(r.data_type, 'uuid', `${r.table_name}.${r.column_name}`);
});

test('identity ids are bigint, and dates and JSON stay text', async () => {
  const { rows } = await db.query(
    `SELECT table_name, column_name, data_type, is_identity FROM information_schema.columns
     WHERE table_schema = 'public' AND (column_name = 'id' OR column_name IN ('logged_at', 'from_date', 'equipment_json', 'exercise_end_at', 'created_at'))`,
  );
  for (const r of rows) {
    if (r.column_name === 'id' && r.table_name === 'allowed_users') {
      // A person's identity is random, never a counter someone could walk.
      assert.equal(r.data_type, 'uuid');
    } else if (r.column_name === 'id') {
      assert.equal(r.data_type, 'bigint', r.table_name);
      assert.equal(r.is_identity, 'YES', r.table_name);
    } else {
      assert.equal(r.data_type, 'text', `${r.table_name}.${r.column_name}`);
    }
  }
});

test("the baseline's revoke from anon and authenticated removes what a grant gave them", async () => {
  // The scratch database has the two roles (the auth stub). Grant on a table and run the same
  // guarded block again: the privileges must go.
  const sql = readFileSync(join(DEFAULT_DIR, BASELINE), 'utf8');
  const start = sql.lastIndexOf('do $$', sql.indexOf('revoke all on all tables in schema public'));
  const block = sql.slice(start, sql.indexOf('\n$$;', start) + 4);
  const fresh = await makeScratchDb();
  try {
    await fresh.query('GRANT SELECT ON allowed_users, sessions TO anon, authenticated');
    await fresh.query('GRANT USAGE ON ALL SEQUENCES IN SCHEMA public TO anon');
    const has = (role: string) =>
      fresh.query(
        `SELECT has_table_privilege('${role}', 'allowed_users', 'SELECT') AS t,
                has_table_privilege('${role}', 'sessions', 'SELECT') AS s,
                has_sequence_privilege('${role}', 'sessions_id_seq', 'USAGE') AS q`,
      );
    assert.equal((await has('anon')).rows[0]?.t, true);
    await fresh.query(block);
    for (const role of ['anon', 'authenticated']) {
      const r = (await has(role)).rows[0];
      assert.deepEqual([r?.t, r?.s, r?.q], [false, false, false], role);
    }
  } finally {
    await fresh.close();
  }
});

test('a second run of the runner applies nothing and changes nothing', async () => {
  const before = await db.query('SELECT name, applied_at FROM _migrations');
  assert.deepEqual(before.rows.map((r) => r.name).sort(), MIGRATIONS);
  const applied = await migrate(db);
  assert.deepEqual(applied, []);
  const after = await db.query('SELECT name, applied_at FROM _migrations');
  assert.deepEqual(after.rows, before.rows);
});

test('two runners started together apply each file once: the second waits for the lock, sees it applied and skips it', async () => {
  const empty = mkdtempSync(join(tmpdir(), 'mig-empty-'));
  const fresh = await makeScratchDb({ dir: empty });
  try {
    assert.deepEqual((await fresh.query('SELECT name FROM _migrations')).rows, []);
    const [a, b] = await Promise.all([migrate(fresh), migrate(fresh)]);
    assert.deepEqual([...a, ...b].sort(), MIGRATIONS, 'each file was applied by one runner only');
    assert.deepEqual((await fresh.query('SELECT name FROM _migrations')).rows.map((r) => r.name).sort(), MIGRATIONS);
  } finally {
    await fresh.close();
  }
});

test('each migration runs in one transaction: a failing file leaves no trace and is not recorded', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'mig-'));
  copyFileSync(join(DEFAULT_DIR, BASELINE), join(dir, BASELINE));
  writeFileSync(join(dir, '999_bad.sql'), 'CREATE TABLE half_done (id int); SELECT 1/0;');
  const fresh = await makeScratchDb();
  try {
    await assert.rejects(migrate(fresh, { dir }), /applying 999_bad\.sql/);
    assert.equal((await fresh.query("SELECT to_regclass('half_done') AS t")).rows[0]?.t, null);
    assert.deepEqual((await fresh.query('SELECT name FROM _migrations')).rows.map((r) => r.name).sort(), MIGRATIONS);
  } finally {
    await fresh.close();
  }
});

test('the command applies to a database off this machine only with --yes, and needs no --yes when nothing is pending', async () => {
  const remote = 'postgres://dbuser-xyz:pw-xyz@db.example.com:5432/postgres';
  const fresh = await makeScratchDb({ dir: mkdtempSync(join(tmpdir(), 'mig-empty-')) });
  try {
    const lines: string[] = [];
    assert.equal(await runMigrations(fresh, { url: remote, yes: false, log: (m) => lines.push(m) }), 1);
    assert.deepEqual((await fresh.query('SELECT name FROM _migrations')).rows, [], 'nothing applied');
    assert.ok(
      MIGRATIONS.every((f) => lines.some((l) => l.includes(f))),
      'the plan names every pending file',
    );
    assert.ok(lines.some((l) => l.includes('db.example.com')) && !lines.some((l) => l.includes('-xyz')), 'the host, never the user or password');

    assert.equal(await runMigrations(fresh, { url: 'postgres://postgres@127.0.0.1:5432/postgres', yes: false }), 0, 'a local host needs no --yes');
    assert.deepEqual((await fresh.query('SELECT name FROM _migrations')).rows.map((r) => r.name).sort(), MIGRATIONS);

    assert.equal(await runMigrations(fresh, { url: remote, yes: false }), 0, 'nothing pending');
  } finally {
    await fresh.close();
  }
});

test('the plan only reads: a database never migrated gets no _migrations table from a refused run, and --yes applies', async () => {
  const fresh = await makeScratchDb({ dir: mkdtempSync(join(tmpdir(), 'mig-empty-')) });
  try {
    await fresh.query('DROP TABLE _migrations');
    const remote = 'postgres://owner:secret@db.example.com:5432/postgres';
    assert.equal(await runMigrations(fresh, { url: remote, yes: false }), 1);
    assert.equal((await fresh.query("SELECT to_regclass('public._migrations') AS t")).rows[0]?.t, null);
    assert.equal(await runMigrations(fresh, { url: remote, yes: true }), 0);
    assert.deepEqual((await fresh.query('SELECT name FROM _migrations')).rows.map((r) => r.name).sort(), MIGRATIONS);
  } finally {
    await fresh.close();
  }
});

test('each migration transaction starts with a 5 s lock_timeout, and it does not outlive the transaction', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'mig-lock-'));
  writeFileSync(join(dir, '001_probe.sql'), "CREATE TABLE lock_probe AS SELECT current_setting('lock_timeout') AS v;");
  const fresh = await makeScratchDb({ dir: mkdtempSync(join(tmpdir(), 'mig-empty-')) });
  try {
    await migrate(fresh, { dir });
    assert.equal((await fresh.query('SELECT v FROM lock_probe')).rows[0]?.v, '5s');
    assert.notEqual((await fresh.query("SELECT current_setting('lock_timeout') AS v")).rows[0]?.v, '5s');
  } finally {
    await fresh.close();
  }
});

test('constraints reject a bad value: json text, experience, a non-uuid id', async () => {
  await assert.rejects(db.query("INSERT INTO preferences (user_id, equipment_json) VALUES (gen_random_uuid(), 'not json')"));
  await assert.rejects(db.query("INSERT INTO preferences (user_id, experience) VALUES (gen_random_uuid(), 'god')"));
  await assert.rejects(db.query("INSERT INTO sessions (workout, day, logged_at, user_id) VALUES ('w','d','x','abc')"));
});
