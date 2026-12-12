#!/usr/bin/env node
/**
 * Validates the exercise bank (data/exercises.json with the deployment's instance/exercises.json
 * applied, lib/catalog/load.ts) against the vocabulary in scripts/exercises/vocab.ts and the
 * equipment list (likewise merged).
 *
 * Usage:
 *   node scripts/exercises/validate.ts
 *   node scripts/exercises/validate.ts --require-patterns horizontal-push,squat [--min 4]
 *   node scripts/exercises/validate.ts --bank <other-bank.json>
 *
 * Prints one error per line as "<id>: <field>: <message>" and exits 1, or prints
 * "OK: <n> exercises" and exits 0. With --require-patterns, also exits 1 when any listed
 * pattern has fewer than --min (default 4) entries.
 *
 * Library use: validateBank(bank, equipmentKeys) returns an array of error strings.
 */

import { readFileSync } from 'node:fs';
import { type BankRow, catalogLanguage, INSTANCE_ROOT, loadBank, loadEquipment } from '../../lib/catalog/load.ts';
import { ArgError, type FlagSpec, type FlagValues, parseFlags } from '../../lib/cli/args.ts';
import type { Language } from '../../lib/i18n/language.ts';
import { type BankInfo, needsGuidance, validateGuidance } from './guidance.ts';
import type { BankEntry } from './vocab.ts';
import vocab from './vocab.ts';

const FIELDS = ['id', 'name', 'aliases', 'pattern', 'primary', 'secondary', 'equipment', 'roles', 'fatigue', 'unilateral', 'variation', 'contra', 'cues', 'video_id'];
/** Present on an entry only when it has guidance (required for `main` and `secondary` entries). */
const OPTIONAL_FIELDS = ['guidance'];

const KEBAB = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const MAX_CUES = 240;
const MAX_SENTENCES = 3;

const normalizeName = (s: unknown): string =>
  String(s)
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');

const isStringArray = (v: unknown): v is string[] => Array.isArray(v) && v.every((x) => typeof x === 'string');

const countSentences = (text: string): number =>
  text
    .split(/[.!?]+(?:\s+|$)/)
    .map((s) => s.trim())
    .filter(Boolean).length;

/** `language`: the bank's words (English by default); the guidance rules that read words read that language (`validateGuidance`). */
function validateBank(bank: unknown, equipmentKeys: Iterable<string>, { language = 'en' }: { language?: Language } = {}): string[] {
  if (!Array.isArray(bank)) return ['bank: not an array'];

  const errors: string[] = [];
  const knownEquipment = new Set(equipmentKeys);
  const ids = new Map<string, number>();
  const names = new Map<string, number>(); // normalized name or alias -> index of the entry that owns it
  // id -> equipment, pattern and contra of every entry, so a guidance `alternatives` list can be checked against the bank
  const infoById = new Map<string, BankInfo>();
  for (const e of bank) if (e && typeof e === 'object' && typeof e.id === 'string') infoById.set(e.id, { equipment: e.equipment, pattern: e.pattern, contra: e.contra });

  bank.forEach((entry: BankEntry | null, index: number) => {
    const id = entry && typeof entry.id === 'string' && entry.id ? entry.id : `#${index}`;
    const err = (field: string, message: string): number => errors.push(`${id}: ${field}: ${message}`);

    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
      err('entry', 'not an object');
      return;
    }

    for (const key of Object.keys(entry)) {
      if (!FIELDS.includes(key) && !OPTIONAL_FIELDS.includes(key)) err(key, 'unknown field');
    }
    for (const key of FIELDS) {
      if (!(key in entry)) err(key, 'missing');
    }

    // id
    if (typeof entry.id !== 'string' || !KEBAB.test(entry.id)) {
      err('id', 'must be kebab-case (lowercase letters, digits, hyphens)');
    } else if (ids.has(entry.id)) {
      err('id', `duplicate id (also entry #${ids.get(entry.id)})`);
    } else {
      ids.set(entry.id, index);
    }

    // name and aliases
    if (typeof entry.name !== 'string' || !entry.name.trim()) err('name', 'must be a non-empty string');
    if (!isStringArray(entry.aliases) || entry.aliases.some((a) => !a.trim())) {
      err('aliases', 'must be an array of non-empty strings');
    }
    const labels = [entry.name, ...(Array.isArray(entry.aliases) ? entry.aliases : [])].filter((x) => typeof x === 'string' && x.trim());
    const seenHere = new Set();
    for (const label of labels) {
      const norm = normalizeName(label);
      if (!norm) {
        err('name', `"${label}" has no letters or digits`);
        continue;
      }
      if (seenHere.has(norm)) {
        err('aliases', `"${label}" duplicates another name or alias of this entry`);
        continue;
      }
      seenHere.add(norm);
      if (names.has(norm) && names.get(norm) !== index) {
        const other = bank[names.get(norm) ?? -1] as BankEntry | undefined;
        const otherId = other && typeof other.id === 'string' && other.id ? other.id : `#${names.get(norm)}`;
        err('name', `"${label}" collides with an entry named or aliased the same: ${otherId}`);
      } else {
        names.set(norm, index);
      }
    }

    const pattern = typeof entry.pattern === 'string' ? entry.pattern : '';

    // enums and arrays
    const checkEnumArray = (field: string, allowed: string[], { nonEmpty = false }: { nonEmpty?: boolean } = {}): void => {
      const value = entry[field];
      if (!isStringArray(value)) {
        err(field, 'must be an array of strings');
        return;
      }
      if (nonEmpty && value.length === 0) err(field, 'must not be empty');
      if (new Set(value).size !== value.length) err(field, 'contains duplicates');
      for (const v of value) {
        if (!allowed.includes(v)) err(field, `unknown value "${v}"`);
      }
    };

    if (!vocab.PATTERNS.includes(pattern)) err('pattern', `unknown pattern "${entry.pattern}"`);
    checkEnumArray('primary', vocab.MUSCLES, { nonEmpty: true });
    checkEnumArray('secondary', vocab.MUSCLES);
    checkEnumArray('roles', vocab.ROLES, { nonEmpty: true });
    checkEnumArray('contra', vocab.CONTRA);

    if (isStringArray(entry.primary) && isStringArray(entry.secondary)) {
      for (const m of entry.secondary) {
        if (entry.primary.includes(m)) err('secondary', `"${m}" is also in primary`);
      }
    }

    // equipment
    if (!isStringArray(entry.equipment)) {
      err('equipment', 'must be an array of strings');
    } else {
      if (new Set(entry.equipment).size !== entry.equipment.length) {
        err('equipment', 'contains duplicates');
      }
      for (const key of entry.equipment) {
        if (vocab.NON_REQUIREMENT_EQUIPMENT.includes(key)) {
          err('equipment', `"${key}" cannot be an exercise requirement`);
        } else if (!knownEquipment.has(key)) {
          err('equipment', `unknown equipment key "${key}"`);
        }
      }
    }

    // scalars
    if (typeof entry.fatigue !== 'number' || !Number.isInteger(entry.fatigue) || entry.fatigue < 1 || entry.fatigue > 3) {
      err('fatigue', 'must be an integer from 1 to 3');
    }
    if (typeof entry.unilateral !== 'boolean') err('unilateral', 'must be a boolean');
    if (!isStringArray(entry.variation) || entry.variation.some((v) => !KEBAB.test(v))) {
      err('variation', 'must be an array of kebab-case strings');
    } else if (new Set(entry.variation).size !== entry.variation.length) {
      err('variation', 'contains duplicates');
    }

    if (typeof entry.cues !== 'string' || !entry.cues.trim()) {
      err('cues', 'must be a non-empty string');
    } else {
      if (entry.cues.length > MAX_CUES) err('cues', `longer than ${MAX_CUES} characters`);
      if (countSentences(entry.cues) > MAX_SENTENCES) {
        err('cues', `more than ${MAX_SENTENCES} sentences`);
      }
    }

    // One source for videos: `guidance.videos` (a person watched them). The coach's `video_id` stays null.
    if (entry.video_id !== null) err('video_id', 'rule single-video-source: must be null; record a video in guidance.videos');

    // guidance: required for main and secondary entries, complete and within limits wherever present
    if ('guidance' in entry) {
      validateGuidance(entry.guidance, { id, pattern: entry.pattern, cues: entry.cues, contra: entry.contra, bank: infoById, language }, err);
    } else if (needsGuidance(entry.roles)) {
      err('guidance', 'rule guidance-required: every main and secondary exercise needs guidance');
    }

    // semantic rules
    const patternKnown = vocab.PATTERNS.includes(pattern);
    if (patternKnown && isStringArray(entry.primary) && entry.primary.length > 0) {
      const allowed = vocab.PATTERN_PRIMARY[pattern] ?? [];
      if (!allowed.includes(entry.primary[0] ?? '')) {
        err('primary', `rule pattern-primary: "${entry.primary[0]}" is not a primary muscle for ${entry.pattern} (allowed: ${allowed.join(', ')})`);
      }
    }
    if (patternKnown && isStringArray(entry.equipment)) {
      for (const key of entry.equipment) {
        const allowedPatterns = vocab.EQUIPMENT_PATTERNS[key];
        if (allowedPatterns && !allowedPatterns.includes(pattern)) {
          err('pattern', `rule equipment-pattern: ${key} is used for ${allowedPatterns.join(', ')}, not ${entry.pattern}`);
        }
      }
      if (entry.equipment.length === 0 && !vocab.BODYWEIGHT_PATTERNS.includes(pattern)) {
        err('equipment', `rule bodyweight-pattern: ${entry.pattern} cannot be done with no equipment`);
      }
    }
    if (patternKnown) {
      for (const rule of vocab.CONTRA_RULES) {
        if (rule.when(entry) && !(Array.isArray(entry.contra) && entry.contra.includes(rule.require))) {
          err('contra', `rule ${rule.name}: must include "${rule.require}"`);
        }
      }
    }
  });

  return errors;
}

/**
 * The merged bank (data/exercises.json in the deployment's language, with instance/exercises.json applied) checked against the merged equipment
 * keys, or a throw that lists every error: what the coach plans from, and what the build and `npm run doctor` check.
 */
function loadValidBank(instanceRoot: string | null = INSTANCE_ROOT): BankRow[] {
  const bank = loadBank(instanceRoot);
  const errors = validateBank(
    bank,
    loadEquipment(instanceRoot).map((e) => e.key),
    { language: catalogLanguage(instanceRoot) },
  );
  if (errors.length > 0) throw new Error(`the exercise bank does not pass npm run validate:exercises:\n${errors.join('\n')}`);
  return bank;
}

const messageOf = (e: unknown): string => (e instanceof Error ? e.message : String(e));

const USAGE = 'usage: validate.ts [--bank <file>] [--require-patterns a,b,c [--min N]]';

// Strict parsing: a missing value, a non-numeric --min or an unknown argument is an error, so a
// mistyped coverage gate can never pass silently.
interface Options {
  bank: string | null;
  required: string | null;
  min: string | null;
}

const FLAGS = { bank: { type: 'string' }, 'require-patterns': { type: 'string' }, min: { type: 'string' } } satisfies FlagSpec;

function parseArgs(args: string[]): Options {
  let flags: FlagValues<typeof FLAGS>;
  try {
    flags = parseFlags(args, FLAGS);
  } catch (error) {
    if (error instanceof ArgError && error.problem === 'unknown') throw new Error(`unknown argument "${error.arg}"`);
    throw error;
  }
  const options: Options = { bank: flags.bank ?? null, required: flags['require-patterns'] ?? null, min: flags.min ?? null };
  if (options.min !== null) {
    if (options.required === null) throw new Error('--min needs --require-patterns');
    if (!/^[1-9][0-9]*$/.test(options.min)) throw new Error('--min must be a positive integer');
  }
  return options;
}

function main(argv: string[]): void {
  let options: Options;
  try {
    options = parseArgs(argv.slice(2));
  } catch (e) {
    console.error(`ERROR: ${messageOf(e)}\n${USAGE}`);
    process.exit(1);
  }

  let bank: unknown;
  let equipmentKeys: string[];
  try {
    bank = options.bank === null ? loadBank() : JSON.parse(readFileSync(options.bank, 'utf8'));
    equipmentKeys = loadEquipment().map((e) => e.key);
  } catch (e) {
    console.error(`ERROR: ${messageOf(e)}`);
    process.exit(1);
  }

  // A --bank file is checked as English; the deployment's own bank in the deployment's language.
  const errors = validateBank(bank, equipmentKeys, { language: options.bank === null ? catalogLanguage(INSTANCE_ROOT) : 'en' });

  if (options.required !== null) {
    const min = options.min === null ? 4 : Number(options.min);
    for (const pattern of options.required.split(',').filter(Boolean)) {
      if (!vocab.PATTERNS.includes(pattern)) {
        errors.push(`coverage: unknown pattern "${pattern}"`);
        continue;
      }
      const count = Array.isArray(bank) ? bank.filter((e: BankEntry | null) => e && e.pattern === pattern).length : 0;
      if (count < min) errors.push(`coverage: ${pattern} has ${count} entries, needs at least ${min}`);
    }
  }

  if (errors.length > 0) {
    console.error(errors.join('\n'));
    process.exit(1);
  }
  console.log(`OK: ${Array.isArray(bank) ? bank.length : 0} exercises`);
}

if (import.meta.main) main(process.argv);

export { loadValidBank, normalizeName, validateBank };
