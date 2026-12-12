#!/usr/bin/env node
/**
 * Validates the exercise bank (data/exercises.json with the deployment's instance/exercises.json
 * applied, lib/catalog/load.ts) against the vocabulary in lib/catalog/vocab.ts and the
 * equipment list (likewise merged). The rules are `validateBank` in lib/catalog/validate.ts.
 *
 * Usage:
 *   node scripts/exercises/validate.ts
 *   node scripts/exercises/validate.ts --require-patterns horizontal-push,squat [--min 4]
 *   node scripts/exercises/validate.ts --bank <other-bank.json>
 *
 * Prints one error per line as "<id>: <field>: <message>" and exits 1, or prints
 * "OK: <n> exercises" and exits 0. With --require-patterns, also exits 1 when any listed
 * pattern has fewer than --min (default 4) entries.
 */

import { readFileSync } from 'node:fs';
import { catalogLanguage, INSTANCE_ROOT, loadBank, loadEquipment } from '../../lib/catalog/load.ts';
import { validateBank } from '../../lib/catalog/validate.ts';
import type { BankEntry } from '../../lib/catalog/vocab.ts';
import vocab from '../../lib/catalog/vocab.ts';
import { ArgError, type FlagSpec, type FlagValues, parseFlags } from '../../lib/cli/args.ts';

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
