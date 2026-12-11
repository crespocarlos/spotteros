import { readdirSync, readFileSync } from 'node:fs';
import { loadEquipment } from '../../lib/catalog/load.ts';
import { LANGUAGES, type Language } from '../../lib/i18n/language.ts';
import { loadBank } from '../bank.ts';
import type { Rating } from '../history/choices.ts';
import type { Facts, Phase, Profile } from '../types.ts';

const ALL_EQUIPMENT: string[] = loadEquipment().map((e) => e.key);

/** One eval profile as stored in `coach/evals/profiles/<name>.json`. */
export interface EvalCase {
  name: string;
  description: string;
  /** `"@all"` in `equipment` stands for every equipment key the app knows. */
  profile: Profile;
  phase: Phase;
  blockNumber: number;
  /** Blocks the athlete already had: the eval generates them first (deterministically) so the ledger is real. */
  priorBlocks: number;
  /** What last block's sessions said, to drive `adapt`; `skippedCount` and `stalledCount` pick that many exercises of the newest prior block. */
  facts?: Partial<Facts> & { skippedCount?: number; stalledCount?: number };
  /** Exercise ids the athlete excluded ("Never again"), applied to this block only: the prior blocks were planned before. */
  excluded?: string[];
  /** The athlete's newest rating per exercise id (1 Good, 0 OK, -1 Not for me), applied to this block only, like `excluded`. */
  ratings?: Record<string, Rating>;
  /**
   * The language the block's schedule is written in (day titles, reasons), whatever the deployment's: a pt-BR profile
   * checks the coach's Portuguese offline (the `language` validator). The bank stays the deployment's.
   */
  language?: Language;
}

const PROFILE_KEYS = ['experience', 'goal', 'days_min', 'days_max', 'session_minutes', 'equipment', 'avoid_equipment', 'injuries'];
const GOALS = ['powerbuilding', 'hypertrophy', 'strength', 'fat_loss', 'maintenance', 'general_fitness'];

function parseCase(file: string, raw: unknown): EvalCase {
  const fail = (why: string): never => {
    throw new Error(`eval profile ${file}: ${why}`);
  };
  if (typeof raw !== 'object' || raw === null) return fail('not an object');
  const c = raw as Record<string, unknown>;
  if (typeof c.name !== 'string' || `${c.name}.json` !== file) fail(`"name" must equal the file name (${file})`);
  if (typeof c.description !== 'string' || c.description === '') fail('"description" is required');
  const profile = c.profile as Record<string, unknown> | undefined;
  if (!profile) return fail('"profile" is required');
  for (const key of PROFILE_KEYS) if (!(key in profile)) fail(`profile.${key} is missing`);
  if (!GOALS.includes(String(profile.goal))) fail(`unknown goal ${String(profile.goal)}`);
  const equipment = (profile.equipment as string[]).flatMap((k) => (k === '@all' ? ALL_EQUIPMENT : [k]));
  for (const k of [...equipment, ...(profile.avoid_equipment as string[])]) if (!ALL_EQUIPMENT.includes(k)) fail(`unknown equipment key ${k}`);
  if (c.excluded !== undefined) {
    if (!Array.isArray(c.excluded) || !c.excluded.every((id) => typeof id === 'string')) fail('"excluded" must be a list of exercise ids');
    const bankIds = new Set(loadBank().map((e) => e.id));
    for (const id of c.excluded as string[]) if (!bankIds.has(id)) fail(`excluded id ${id} is not in the exercise bank`);
  }
  if (c.language !== undefined && !(LANGUAGES as readonly unknown[]).includes(c.language)) fail(`"language" must be one of ${LANGUAGES.join(', ')}`);
  if (c.ratings !== undefined) {
    if (typeof c.ratings !== 'object' || c.ratings === null || Array.isArray(c.ratings)) fail('"ratings" must be an object of exercise id to 1, 0 or -1');
    const bankIds = new Set(loadBank().map((e) => e.id));
    for (const [id, r] of Object.entries(c.ratings as Record<string, unknown>)) {
      if (!bankIds.has(id)) fail(`rated id ${id} is not in the exercise bank`);
      if (r !== 1 && r !== 0 && r !== -1) fail(`the rating of ${id} must be 1, 0 or -1`);
    }
  }
  return {
    name: c.name as string,
    description: c.description as string,
    profile: { ...(profile as unknown as Profile), equipment },
    phase: (c.phase as Phase | undefined) ?? 'volume',
    blockNumber: typeof c.blockNumber === 'number' ? c.blockNumber : 1,
    priorBlocks: typeof c.priorBlocks === 'number' ? c.priorBlocks : 0,
    ...(c.facts ? { facts: c.facts as NonNullable<EvalCase['facts']> } : {}),
    ...(Array.isArray(c.excluded) ? { excluded: c.excluded as string[] } : {}),
    ...(c.ratings !== undefined ? { ratings: c.ratings as Record<string, Rating> } : {}),
    ...(c.language !== undefined ? { language: c.language as Language } : {}),
  };
}

/** Every profile in `coach/evals/profiles/`, sorted by name. */
export function loadCases(dir = new URL('./profiles/', import.meta.url)): EvalCase[] {
  return readdirSync(dir)
    .filter((f) => f.endsWith('.json'))
    .sort()
    .map((f) => parseCase(f, JSON.parse(readFileSync(new URL(f, dir), 'utf8'))));
}
