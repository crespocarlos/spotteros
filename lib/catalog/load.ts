/**
 * The exercise bank and the equipment list as everything reads them: the template's `data/exercises.json` and
 * `data/equipment.json`, merged with the deployment's optional overlays `instance/exercises.json` and
 * `instance/equipment.json` (instance/README.md, "Your own exercises and equipment"). Without an overlay the result is
 * the template's file as it is. An overlay that breaks a rule throws with every problem it has: nothing reads half of one.
 *
 * An overlay is `{ "add": [entries], "override": { "<id or key>": { fields } } }`. `add` appends whole new entries;
 * `override` replaces the listed fields of a template entry. A template entry cannot be removed. Before the overlay, a
 * deployment in another language gets the template's translation of its words (`data/i18n/<language>/`, `translate`). The bank's full rules
 * (vocabulary, cue length, guidance) are checked on the merged bank by `validateBank` (scripts/exercises/validate.ts),
 * which the coach and `npm run validate:exercises` run; the equipment list has no other check, so it is checked here.
 */
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { type Language, readLanguage } from '../i18n/language.ts';

const ROOT = join(import.meta.dirname, '..', '..');

/** The deployment's folder. Pass `null` instead for the template's lists alone. */
export const INSTANCE_ROOT = join(ROOT, 'instance');

export interface BankRow {
  id: string;
  name: string;
  aliases: string[];
  cues: string;
  guidance?: unknown;
  [field: string]: unknown;
}

export interface EquipmentItem {
  key: string;
  label: string;
  category: string;
}

type Overlay = 'exercises.json' | 'equipment.json';

type Check = (value: unknown) => string | null;

const isObject = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === 'object' && !Array.isArray(v);
const text: Check = (v) => (typeof v === 'string' && v.trim() !== '' ? null : 'must be a non-empty string');
const EQUIPMENT_KEY = /^[a-z0-9_]+$/;

interface Spec {
  /** The field that names an entry. */
  idField: 'id' | 'key';
  /** The fields an override may replace, each with its check. Every other field belongs to the template. */
  overrides: Record<string, Check>;
  /** The problems of one added entry. */
  checkAdded: (entry: Record<string, unknown>) => string[];
}

const BANK: Spec = {
  idField: 'id',
  overrides: {
    name: text,
    aliases: (v) => (Array.isArray(v) && v.every((a) => typeof a === 'string') ? null : 'must be an array of strings'),
    cues: text,
    guidance: (v) => (isObject(v) ? null : 'must be an object'),
  },
  // The rest is validateBank's: it sees the merged bank.
  checkAdded: () => [],
};

const EQUIPMENT: Spec = {
  idField: 'key',
  overrides: { label: text, category: text },
  checkAdded: (entry) => [
    ...(EQUIPMENT_KEY.test(String(entry.key)) ? [] : ['"key" must be lower-case letters, digits and underscores']),
    ...(['label', 'category'] as const).flatMap((f) => (text(entry[f]) === null ? [] : [`"${f}" must be a non-empty string`])),
    ...Object.keys(entry)
      .filter((f) => !['key', 'label', 'category'].includes(f))
      .map((f) => `unknown field "${f}" (an item is key, label and category)`),
  ],
};

/** The template's entries with the overlay applied: overrides in place, additions at the end. Throws every problem of the overlay at once. */
function merge<T extends object>(template: readonly T[], overlay: unknown, spec: Spec, file: string): T[] {
  const { idField } = spec;
  const errors: string[] = [];
  const allowed = Object.keys(spec.overrides).join(', ');
  if (!isObject(overlay)) throw new Error(`${file}: must be an object with "add" and/or "override"`);
  for (const key of Object.keys(overlay)) if (key !== 'add' && key !== 'override') errors.push(`unknown key "${key}" (allowed: add, override; a template entry cannot be removed)`);
  const add = overlay.add ?? [];
  const override = overlay.override ?? {};
  if (!Array.isArray(add)) errors.push('"add" must be an array of entries');
  if (!isObject(override)) errors.push(`"override" must be an object keyed by ${idField}`);
  const known = new Set(template.map((entry) => (entry as Record<string, unknown>)[idField]));
  const added = new Set<string>();
  for (const [i, entry] of (Array.isArray(add) ? add : []).entries()) {
    if (!isObject(entry) || typeof entry[idField] !== 'string') {
      errors.push(`add[${i}]: must be an object with a string "${idField}"`);
      continue;
    }
    const id = entry[idField] as string;
    if (known.has(id)) errors.push(`add[${i}]: "${id}" is a template entry: change its fields under "override"`);
    else if (added.has(id)) errors.push(`add[${i}]: "${id}" is added twice`);
    added.add(id);
    errors.push(...spec.checkAdded(entry).map((problem) => `add[${i}] "${id}": ${problem}`));
  }
  const overrides = isObject(override) ? override : {};
  for (const [id, fields] of Object.entries(overrides)) {
    if (!known.has(id)) errors.push(`override "${id}": no template entry has this ${idField}${added.has(id) ? ' (it is one of yours: edit it under "add")' : ''}`);
    if (!isObject(fields) || Object.keys(fields).length === 0) {
      errors.push(`override "${id}": must be an object with at least one of ${allowed}`);
      continue;
    }
    for (const [field, value] of Object.entries(fields)) {
      const check = spec.overrides[field];
      const problem = check ? check(value) : `cannot be overridden (only ${allowed}): add an entry with its own ${idField} instead`;
      if (problem !== null) errors.push(`override "${id}": "${field}" ${problem}`);
    }
  }
  if (errors.length > 0) throw new Error(errors.map((e) => `${file}: ${e}`).join('\n'));
  const merged = template.map((entry) => {
    const fields = overrides[String((entry as Record<string, unknown>)[idField])];
    return fields === undefined ? entry : { ...entry, ...(fields as Partial<T>) };
  });
  return [...merged, ...(add as T[])];
}

const readJson = (path: string): unknown => {
  try {
    return JSON.parse(readFileSync(path, 'utf8'));
  } catch (error) {
    throw new Error(`${shown(path)}: not valid JSON: ${(error as Error).message}`);
  }
};

/** A path as messages show it: from the repository root when it is inside it. */
const shown = (path: string): string => (path.startsWith(ROOT) ? relative(ROOT, path) : path);

/**
 * The template list `template` with the overlay object `overlay` applied, without reading a file: what `npm run upgrade`
 * runs against the list of the release it would merge. Throws every problem of the overlay at once, each prefixed `file`.
 */
export const mergeOverlay = (name: Overlay, template: readonly object[], overlay: unknown, file = `instance/${name}`): object[] =>
  merge(template, overlay, name === 'exercises.json' ? BANK : EQUIPMENT, file);

/** Whether the deployment has this overlay. */
export const overlayExists = (name: Overlay, instanceRoot: string = INSTANCE_ROOT): boolean => existsSync(join(instanceRoot, name));

/**
 * The words of a guidance a translation may replace, each a text or a list of texts. The rest of a guidance (status,
 * search terms, alternatives, videos) is the template's in every language.
 */
export const GUIDANCE_TEXT_FIELDS = ['summary', 'setup', 'steps', 'mistakes', 'breathing', 'safety', 'find_it'] as const;

const textOrTexts: Check = (v) => (text(v) === null || (Array.isArray(v) && v.length > 0 && v.every((x) => text(x) === null)) ? null : 'must be a non-empty string or list of strings');

/**
 * The template's list in the deployment's language: `data/i18n/<language>/<name>`, an object keyed by id (or key) whose
 * entries replace the words of a template entry and nothing else. Every problem throws at once, as for an overlay: an
 * unknown id, a field that is not words (only the fields an override may set; for a guidance, `GUIDANCE_TEXT_FIELDS`),
 * or a guidance where the template entry has none. A guidance is merged field by field, so its ids and videos stay.
 */
function translate<T extends object>(template: readonly T[], translation: unknown, spec: Spec, file: string): T[] {
  const { idField } = spec;
  if (!isObject(translation)) throw new Error(`${file}: must be an object keyed by ${idField}`);
  const byId = new Map(template.map((entry) => [String((entry as Record<string, unknown>)[idField]), entry as Record<string, unknown>]));
  const errors: string[] = [];
  for (const [id, fields] of Object.entries(translation)) {
    const entry = byId.get(id);
    if (entry === undefined) errors.push(`"${id}": no template entry has this ${idField}`);
    if (!isObject(fields)) {
      errors.push(`"${id}": must be an object of ${Object.keys(spec.overrides).join(', ')}`);
      continue;
    }
    for (const [field, value] of Object.entries(fields)) {
      const check = spec.overrides[field];
      if (field === 'source') {
        if (typeof value !== 'string') errors.push(`"${id}": "source" must be the hash of the English it translates (translationSource)`);
      } else if (field === 'guidance') {
        if (!isObject(value)) errors.push(`"${id}": "guidance" must be an object`);
        else if (entry !== undefined && !isObject(entry.guidance)) errors.push(`"${id}": "guidance" given, but the template entry has none`);
        else
          for (const [key, words] of Object.entries(value)) {
            if (!(GUIDANCE_TEXT_FIELDS as readonly string[]).includes(key)) errors.push(`"${id}": "guidance.${key}" is not translated (only ${GUIDANCE_TEXT_FIELDS.join(', ')})`);
            else if (textOrTexts(words) !== null) errors.push(`"${id}": "guidance.${key}" ${textOrTexts(words)}`);
          }
      } else if (check === undefined) errors.push(`"${id}": "${field}" is not translated (only ${Object.keys(spec.overrides).join(', ')})`);
      else if (check(value) !== null) errors.push(`"${id}": "${field}" ${check(value)}`);
    }
  }
  if (errors.length > 0) throw new Error(errors.map((e) => `${file}: ${e}`).join('\n'));
  return template.map((entry) => {
    const fields = translation[String((entry as Record<string, unknown>)[idField])] as Record<string, unknown> | undefined;
    if (fields === undefined) return entry;
    const own = entry as Record<string, unknown>;
    const { source: _source, ...words } = fields;
    const guidance = isObject(words.guidance) ? { guidance: { ...(own.guidance as Record<string, unknown>), ...words.guidance } } : {};
    return { ...entry, ...words, ...guidance };
  });
}

/**
 * A short hash of the English a translation entry translates: every text field a translation may set (`BANK.overrides`:
 * an exercise's name, aliases, cues and guidance words; an item's label and category). The aliases count because a
 * translation keeps the English ones among its own, for imported history. Each entry of `data/i18n/<language>/` stores it as `source`; lib/catalog/i18n.test.ts fails when
 * the template's English changed since, naming the ids to translate again (`node scripts/i18n-sources.ts` then
 * refreshes the hashes).
 */
export function translationSource(name: Overlay, entry: Readonly<Record<string, unknown>>): string {
  const guidance = isObject(entry.guidance) ? entry.guidance : {};
  const english = name === 'exercises.json' ? [entry.name, entry.aliases, entry.cues, ...GUIDANCE_TEXT_FIELDS.map((f) => guidance[f] ?? null)] : [entry.label, entry.category];
  return createHash('sha256').update(JSON.stringify(english)).digest('hex').slice(0, 12);
}

/** `translate` without reading a file, for the tests: the template list `template` in the words of `translation`. */
export const translateList = (name: Overlay, template: readonly object[], translation: unknown, file = `data/i18n/<language>/${name}`): object[] =>
  translate(template, translation, name === 'exercises.json' ? BANK : EQUIPMENT, file);

/** The deployment's language (`language` of `instance/spotter.config.json` alone, `readLanguage`, cached per folder); English for `null`. */
export const catalogLanguage = (instanceRoot: string | null): Language => (instanceRoot === null ? 'en' : readLanguage(instanceRoot));

/** The template's translation of a list into `language`, or null for English (the template's own words). */
export const translationPath = (name: Overlay, language: Language): string | null => (language === 'en' ? null : join(ROOT, 'data', 'i18n', language, name));

/**
 * The list as a deployment reads it: the template's, then its translation into the deployment's language, then the
 * deployment's own overlay, which wins. `null` reads the template's list alone, in English: what generated files and the
 * template's own syncs are made from.
 */
function load<T extends object>(name: Overlay, spec: Spec, instanceRoot: string | null): T[] {
  const template = readJson(join(ROOT, 'data', name)) as T[];
  if (instanceRoot === null) return template;
  const translation = translationPath(name, catalogLanguage(instanceRoot));
  const translated = translation === null ? template : translate(template, readJson(translation), spec, shown(translation));
  if (!overlayExists(name, instanceRoot)) return translated;
  const path = join(instanceRoot, name);
  return merge(translated, readJson(path), spec, shown(path));
}

/** The exercise bank: `data/exercises.json` in the deployment's language, with `instance/exercises.json` applied (`null`: the template's alone). */
export const loadBank = (instanceRoot: string | null = INSTANCE_ROOT): BankRow[] => load<BankRow>('exercises.json', BANK, instanceRoot);

/** The equipment list: `data/equipment.json` in the deployment's language, with `instance/equipment.json` applied (`null`: the template's alone). */
export const loadEquipment = (instanceRoot: string | null = INSTANCE_ROOT): EquipmentItem[] => load<EquipmentItem>('equipment.json', EQUIPMENT, instanceRoot);
