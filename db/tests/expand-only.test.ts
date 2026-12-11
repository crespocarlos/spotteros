/**
 * Every migration must be expand-only, so the schema is always compatible with the previous frontend
 * (Netlify runs the migration before the new build is live, and a phone can hold the old build for
 * weeks). Rejected unless the file carries `-- approved-destructive: <reason>`:
 *   DROP anything, RENAME anything, ALTER COLUMN ... TYPE, and a NOT NULL added to an existing table
 *   without a DEFAULT (ADD COLUMN ... NOT NULL, ALTER COLUMN ... SET NOT NULL).
 * The baseline (000) is checked too: it only creates, so it passes without an approval. A deployment's own
 * migrations (instance/migrations/) are checked by the same rules when there are any.
 */
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { DEFAULT_DIR, INSTANCE_DIR, plannedMigrations } from '../migration-files.ts';

const APPROVAL = /^[ \t]*--[ \t]*approved-destructive:[ \t]*\S.*$/m;

/**
 * One left-to-right pass: whichever token starts first wins, so an apostrophe inside a comment never
 * opens a string and a `--` inside a string never opens a comment. `DO $tag$ ... $tag$` bodies are code
 * and are scanned; other dollar-quoted bodies (function definitions) are blanked.
 */
const TOKEN = /--[^\n]*|\/\*[\s\S]*?\*\/|'(?:[^']|'')*'|"(?:[^"]|"")*"|(\bdo\s+)?\$([A-Za-z_]*)\$([\s\S]*?)\$\2\$/gi;

/** The SQL without comments, string literals, quoted identifiers and function bodies (so a word inside them never counts). */
function stripSql(sql: string): string {
  return sql.replace(TOKEN, (token, doPrefix: string | undefined, _tag: string | undefined, body: string | undefined) => {
    if (token.startsWith('--') || token.startsWith('/*')) return ' ';
    if (token.startsWith("'")) return "''";
    if (token.startsWith('"')) return '""';
    if (doPrefix !== undefined) return ` ${stripSql(body ?? '')} `;
    return ' ';
  });
}

/** The rules a migration breaks; empty when it is expand-only or carries an approval. */
function expandOnlyViolations(sql: string): string[] {
  if (APPROVAL.test(sql)) return [];
  const clean = stripSql(sql);
  const found: string[] = [];
  if (/\bdrop\b/i.test(clean)) found.push('DROP');
  if (/\brename\b/i.test(clean)) found.push('RENAME');
  if (/\balter\s+column\s+\S+\s+(?:set\s+data\s+)?type\b/i.test(clean)) found.push('ALTER COLUMN ... TYPE');
  for (const statement of clean.split(';')) {
    if (!/^\s*alter\s+table\b/i.test(statement)) continue;
    if (/\bset\s+not\s+null\b/i.test(statement)) found.push('SET NOT NULL');
    // Each ADD COLUMN clause is judged alone (clauses are separated by commas outside parentheses).
    for (const clause of addColumnClauses(statement)) {
      if (/\bnot\s+null\b/i.test(clause) && !/\bdefault\b/i.test(clause) && !/\bgenerated\b/i.test(clause)) found.push('NOT NULL without DEFAULT');
    }
  }
  return [...new Set(found)];
}

function addColumnClauses(statement: string): string[] {
  const clauses: string[] = [];
  let depth = 0;
  let current = '';
  for (const ch of statement) {
    if (ch === '(') depth++;
    if (ch === ')') depth--;
    if (ch === ',' && depth === 0) {
      clauses.push(current);
      current = '';
    } else current += ch;
  }
  clauses.push(current);
  return clauses.filter((c) => /\badd\s+(?:column\b|(?!constraint\b|primary\b|unique\b|foreign\b|check\b))/i.test(c));
}

/** The migrations the runner would apply from `dir` and `instanceDir`, each with the rules it breaks (empty when none). */
function checkMigrations(dir: string, instanceDir: string | null): { name: string; found: string[] }[] {
  return plannedMigrations(dir, instanceDir).map(({ name, path }) => ({ name, found: expandOnlyViolations(readFileSync(path, 'utf8')) }));
}

test("every migration, the template's and the deployment's own, is expand-only (or says why not)", () => {
  const checked = checkMigrations(DEFAULT_DIR, INSTANCE_DIR);
  assert.ok(checked.length > 0, 'no migration found: the check would pass on nothing');
  for (const { name, found } of checked) assert.deepEqual(found, [], `${name} is not expand-only; fix it or add "-- approved-destructive: <reason>"`);
});

test("a deployment's own migration is held to the same rule", () => {
  const upstream = mkdtempSync(join(tmpdir(), 'expand-up-'));
  const own = mkdtempSync(join(tmpdir(), 'expand-own-'));
  writeFileSync(join(upstream, '019_ok.sql'), 'CREATE TABLE t (id int);');
  writeFileSync(join(own, '001_add.sql'), 'ALTER TABLE t ADD COLUMN note text;');
  writeFileSync(join(own, '002_drop.sql'), 'ALTER TABLE t DROP COLUMN note;');
  assert.deepEqual(checkMigrations(upstream, own), [
    { name: '019_ok.sql', found: [] },
    { name: 'instance/001_add.sql', found: [] },
    { name: 'instance/002_drop.sql', found: ['DROP'] },
  ]);
});

test('fixture: DROP is rejected', () => {
  assert.deepEqual(expandOnlyViolations('ALTER TABLE sessions DROP COLUMN effort;'), ['DROP']);
  assert.deepEqual(expandOnlyViolations('drop table if exists old_thing;'), ['DROP']);
});

test('fixture: RENAME is rejected', () => {
  assert.deepEqual(expandOnlyViolations('ALTER TABLE sessions RENAME COLUMN effort TO rpe;'), ['RENAME']);
  assert.deepEqual(expandOnlyViolations('ALTER TABLE sessions RENAME TO workouts;'), ['RENAME']);
});

test('fixture: a column type change is rejected', () => {
  assert.deepEqual(expandOnlyViolations('ALTER TABLE sessions ALTER COLUMN effort TYPE bigint;'), ['ALTER COLUMN ... TYPE']);
  assert.deepEqual(expandOnlyViolations('ALTER TABLE sessions ALTER COLUMN effort SET DATA TYPE bigint;'), ['ALTER COLUMN ... TYPE']);
});

test('fixture: NOT NULL without a default is rejected, with a default or on a new table it is fine', () => {
  assert.deepEqual(expandOnlyViolations('ALTER TABLE sessions ADD COLUMN started_at text NOT NULL;'), ['NOT NULL without DEFAULT']);
  assert.deepEqual(expandOnlyViolations('ALTER TABLE sessions ALTER COLUMN effort SET NOT NULL;'), ['SET NOT NULL']);
  assert.deepEqual(expandOnlyViolations("ALTER TABLE sessions ADD COLUMN a text DEFAULT 'x' NOT NULL, ADD COLUMN b int NOT NULL;"), ['NOT NULL without DEFAULT']);
  assert.deepEqual(expandOnlyViolations("ALTER TABLE sessions ADD COLUMN started_at text NOT NULL DEFAULT '';"), []);
  assert.deepEqual(expandOnlyViolations('CREATE TABLE session_sets (id bigint generated always as identity primary key, reps int NOT NULL);'), []);
  assert.deepEqual(expandOnlyViolations('ALTER TABLE sessions ADD COLUMN client_id uuid;'), []);
});

test('fixture: words inside comments, strings and function bodies do not count', () => {
  const sql = `-- we never drop or rename anything
    CREATE FUNCTION f() RETURNS void LANGUAGE plpgsql AS $$ BEGIN DROP TABLE IF EXISTS tmp; END $$;
    COMMENT ON TABLE sessions IS 'rename me, drop me';`;
  assert.deepEqual(expandOnlyViolations(sql), []);
});

test('fixture: the escape hatch needs a reason and lifts every rule', () => {
  assert.deepEqual(expandOnlyViolations('-- approved-destructive: the column was never used\nALTER TABLE sessions DROP COLUMN old;'), []);
  assert.deepEqual(expandOnlyViolations('-- approved-destructive:\nALTER TABLE sessions DROP COLUMN old;'), ['DROP']);
  assert.deepEqual(expandOnlyViolations('ALTER TABLE sessions DROP COLUMN old; -- approved-destructive'), ['DROP']);
});

test('fixture: an apostrophe in a comment does not hide a later DROP', () => {
  assert.deepEqual(expandOnlyViolations("-- the user's data\nALTER TABLE t DROP COLUMN x;\n-- it's done"), ['DROP']);
  assert.deepEqual(expandOnlyViolations("/* it's */ ALTER TABLE t DROP COLUMN x; -- it's done"), ['DROP']);
});

test('fixture: a DROP inside a DO block is caught, inside a function body it is not', () => {
  assert.deepEqual(expandOnlyViolations('DO $$ BEGIN DROP TABLE t; END $$;'), ['DROP']);
  assert.deepEqual(expandOnlyViolations('do $fix$ begin alter table t rename to u; end $fix$;'), ['RENAME']);
  assert.deepEqual(expandOnlyViolations('CREATE FUNCTION f() RETURNS void AS $body$ BEGIN DROP TABLE t; END $body$ LANGUAGE plpgsql;'), []);
  assert.deepEqual(expandOnlyViolations('SELECT "drop" FROM t;'), []);
});

test('fixture: the approval comment lifts the rules for a DO block too', () => {
  assert.deepEqual(expandOnlyViolations('-- approved-destructive: cleanup\nDO $$ BEGIN DROP TABLE t; END $$;'), []);
});
