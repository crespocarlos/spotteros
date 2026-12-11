/**
 * The machine-readable upgrade notes (`scripts/upgrade-notes.json`): per release, the variables and secrets it renamed,
 * newly required or stopped reading. `npm run doctor` warns about a renamed name still set under its old name and about
 * a missing required one, and `npm run upgrade` lists the notes of the releases a merge brings. The CHANGELOG stays the
 * prose record: every entry's names appear in that release's section (upgrade-notes.test.ts), so the two cannot drift.
 *
 * The file is strict: an unknown key, a name that is not UPPER_SNAKE_CASE, an unknown `where` or a repeated version is
 * refused with its path (`notes[1].renamed[0].where`), so a typo fails a test instead of silently checking nothing.
 */
import { readFileSync } from 'node:fs';

/**
 * Where a name lives: the local env (`.env.local`, `.env.production` or the shell, as doctor reads it), a GitHub Actions
 * secret (of the repository or a GitHub environment), a GitHub Actions variable, or the Netlify site's environment.
 */
export const WHERE = ['env', 'github-secret', 'github-variable', 'netlify'] as const;
export type Where = (typeof WHERE)[number];

export interface Renamed {
  from: string;
  to: string;
  where: Where[];
}

export interface Named {
  name: string;
  where: Where[];
}

export interface UpgradeNote {
  /** The release it shipped in (`v0.2.0`), or `Unreleased` until the release is cut (renamed with the CHANGELOG heading). */
  version: string;
  renamed: Renamed[];
  /** Newly required: a deployment without it breaks. */
  required: Named[];
  /** No longer read: safe to delete. */
  removed: Named[];
}

/** The notes file, tracked by the template beside the tools that read it. */
export const NOTES_FILE = 'scripts/upgrade-notes.json';

const VERSION = /^(v\d+\.\d+\.\d+|Unreleased)$/;
const NAME = /^[A-Z][A-Z0-9_]*$/;

type Json = Record<string, unknown>;

function object(value: unknown, path: string, keys: readonly string[], required: readonly string[]): Json {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) throw new Error(`${path}: must be an object`);
  const extra = Object.keys(value).filter((key) => !keys.includes(key));
  if (extra.length > 0) throw new Error(`${path}: unknown key ${extra.join(', ')} (allowed: ${keys.join(', ')})`);
  const missing = required.filter((key) => !(key in value));
  if (missing.length > 0) throw new Error(`${path}: missing ${missing.join(', ')}`);
  return value as Json;
}

function array(value: unknown, path: string): unknown[] {
  if (!Array.isArray(value)) throw new Error(`${path}: must be an array`);
  return value;
}

function name(value: unknown, path: string): string {
  if (typeof value !== 'string' || !NAME.test(value)) throw new Error(`${path}: must be a variable name in UPPER_SNAKE_CASE`);
  return value;
}

function where(value: unknown, path: string): Where[] {
  const list = array(value, path);
  if (list.length === 0) throw new Error(`${path}: must name at least one of ${WHERE.join(', ')}`);
  for (const [i, item] of list.entries()) {
    if (!WHERE.includes(item as Where)) throw new Error(`${path}[${i}]: must be one of ${WHERE.join(', ')}`);
  }
  if (new Set(list).size !== list.length) throw new Error(`${path}: repeats a place`);
  return list as Where[];
}

function named(value: unknown, path: string): Named {
  const item = object(value, path, ['name', 'where'], ['name', 'where']);
  return { name: name(item.name, `${path}.name`), where: where(item.where, `${path}.where`) };
}

/** The notes of a parsed `upgrade-notes.json`, or an error naming the first problem and its path. */
export function parseUpgradeNotes(json: unknown): UpgradeNote[] {
  const root = object(json, NOTES_FILE, ['notes'], ['notes']);
  const seen = new Set<string>();
  return array(root.notes, 'notes').map((value, i) => {
    const path = `notes[${i}]`;
    const entry = object(value, path, ['version', 'renamed', 'required', 'removed'], ['version']);
    if (typeof entry.version !== 'string' || !VERSION.test(entry.version)) throw new Error(`${path}.version: must be vX.Y.Z or Unreleased`);
    if (seen.has(entry.version)) throw new Error(`${path}.version: ${entry.version} has two entries`);
    seen.add(entry.version);
    const renamed = array(entry.renamed ?? [], `${path}.renamed`).map((r, j) => {
      const at = `${path}.renamed[${j}]`;
      const item = object(r, at, ['from', 'to', 'where'], ['from', 'to', 'where']);
      const from = name(item.from, `${at}.from`);
      const to = name(item.to, `${at}.to`);
      if (from === to) throw new Error(`${at}: from and to are the same name`);
      return { from, to, where: where(item.where, `${at}.where`) };
    });
    const required = array(entry.required ?? [], `${path}.required`).map((r, j) => named(r, `${path}.required[${j}]`));
    const removed = array(entry.removed ?? [], `${path}.removed`).map((r, j) => named(r, `${path}.removed[${j}]`));
    if (renamed.length + required.length + removed.length === 0) throw new Error(`${path}: lists no renamed, required or removed name`);
    return { version: entry.version, renamed, required, removed };
  });
}

/** Parses the text of a notes file; a JSON syntax error is refused like any other problem. */
export function parseUpgradeNotesText(text: string): UpgradeNote[] {
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch (error) {
    throw new Error(`${NOTES_FILE}: not valid JSON (${(error as Error).message})`);
  }
  return parseUpgradeNotes(json);
}

/** The notes of this checkout. */
export function loadUpgradeNotes(file = new URL('upgrade-notes.json', import.meta.url)): UpgradeNote[] {
  return parseUpgradeNotesText(readFileSync(file, 'utf8'));
}

/** One line per name: `ANTHROPIC_API_KEY renamed to COACH_API_KEY (env, github-secret)`. */
export function describeNote(note: UpgradeNote): string[] {
  const places = (list: Where[]): string => `(${list.join(', ')})`;
  return [
    ...note.renamed.map((r) => `${r.from} renamed to ${r.to} ${places(r.where)}`),
    ...note.required.map((r) => `${r.name} newly required ${places(r.where)}`),
    ...note.removed.map((r) => `${r.name} no longer read, delete it ${places(r.where)}`),
  ];
}
