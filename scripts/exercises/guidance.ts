/**
 * The `guidance` object of a bank entry: what the app's "How to" sheet shows. This module owns the
 * shape and the rules (sizes, completeness, videos, alternatives, safety wording); validate.ts calls
 * `validateGuidance` for every entry, and `db/gen-guidance-migration.ts` reads the same shape.
 *
 * Rules, each with a test in validate.test.ts:
 *   - every `main` or `secondary` entry has guidance (`guidance-required`); other entries may;
 *   - guidance is complete when present: every field below, no unknown field;
 *   - sizes: summary 120, setup 2-5 steps of 100, steps 3-6 of 140, mistakes 2-3 of 100, breathing 80,
 *     safety 120, find_it 140, search_terms 1-5 of 40;
 *   - alternatives are other bank ids (unique, none is the entry itself); one of them needs no
 *     equipment at all (`bodyweight-alternative`) when the bank has a bodyweight exercise of the same
 *     pattern, else needs only portable gear (`portable-alternative`: mat, bands, strap, ball); and one
 *     shares no `contra` tag with the entry (`alternative-contra`);
 *   - a video needs id, title, channel, verified_by and verified_at (a real date, not in the future);
 *     ids are valid and unique per exercise;
 *   - `status: reviewed` needs `reviewed_by` and `reviewed_at` and no `needs_review`;
 *   - guidance may not restate the cues (the three-sentence template) or nearly all their words;
 *   - the text never gives medical advice; an entry with `contra` tags says when to stop (`safety-stop`)
 *     and names the body area of each tag (`safety-area`), in the bank's language (`SAFETY_RULES`).
 */

import type { Language } from '../../lib/i18n/language.ts';

const GUIDANCE_STATUSES: string[] = ['draft', 'reviewed'];

export const LIMITS = {
  summary: 120,
  setupItem: 100,
  stepsItem: 140,
  mistakesItem: 100,
  breathing: 80,
  safety: 120,
  find_it: 140,
  searchTerm: 40,
  videoTitle: 150,
  videoChannel: 80,
} as const;

/** Item counts (inclusive) of the list fields. */
export const COUNTS = {
  setup: [2, 5],
  steps: [3, 6],
  mistakes: [2, 3],
  search_terms: [1, 5],
  alternatives: [1, 4],
} as const;

export const GUIDANCE_FIELDS = [
  'status',
  'needs_review',
  'reviewed_by',
  'reviewed_at',
  'summary',
  'setup',
  'steps',
  'mistakes',
  'breathing',
  'safety',
  'find_it',
  'search_terms',
  'alternatives',
  'videos',
];
/** Fields a complete entry may leave out. */
export const OPTIONAL_GUIDANCE_FIELDS = ['needs_review', 'reviewed_by', 'reviewed_at'];
const REQUIRED_FIELDS = GUIDANCE_FIELDS.filter((f) => !OPTIONAL_GUIDANCE_FIELDS.includes(f));
const VIDEO_FIELDS = ['id', 'title', 'channel', 'verified_by', 'verified_at', 'start_s'];
const VIDEO_ID = /^[A-Za-z0-9_-]{11}$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

/** Words that turn a movement tip into medical advice. The guidance only ever says "stop", "ease off" or "ask a professional". */
const MEDICAL_CLAIMS = /\b(diagnos\w*|cure[sd]?|curing|treat(?:s|ed|ing|ment)?|therap\w*|rehab\w*|heal(?:s|ed|ing)?|prescri\w*|medical advice|prevents? injur\w*|injury[- ]proof)\b/i;

/** Equipment keys that are portable: a mat, bands, a suspension strap, a ball. */
const PORTABLE = ['floor_mat', 'resistance_bands', 'suspension_trainer', 'stability_ball'];

/** Whether an exercise needs no equipment at all (bodyweight). */
export const isBodyweight = (equipment: unknown): boolean => Array.isArray(equipment) && equipment.length === 0;

/** Whether an exercise needs no gym station (nothing, or only portable gear). */
export const isPortable = (equipment: unknown): boolean => Array.isArray(equipment) && equipment.every((k) => PORTABLE.includes(String(k)));

/** The body area a safety line must name for each `contra` tag, in English. */
export const SAFETY_AREAS: Record<string, RegExp> = {
  'lumbar-load': /\b(lower back|back|spine)\b/i,
  'elbow-load': /\belbows?\b/i,
  'wrist-load': /\bwrists?\b/i,
  overhead: /\bshoulders?\b/i,
  'shoulder-extension-loaded': /\bshoulders?\b/i,
  'deep-knee-flexion': /\bknees?\b/i,
  impact: /\b(knees?|ankles?|joints?|feet|foot)\b/i,
};

/** A whole Portuguese word: `\b` knows no accented letter, so the edges are any non-letter. */
const pt = (alternatives: string): RegExp => new RegExp(`(?<!\\p{L})(?:${alternatives})(?!\\p{L})`, 'iu');

/**
 * The safety rules in each language of the catalogue (`data/i18n/<language>/`): the stop instruction and the body area
 * of each contra tag (the same tags as `SAFETY_AREAS`). A bank in that language, its translation and the owner's own
 * entries alike, is checked with them.
 */
export const SAFETY_RULES: Record<Language, { stop: RegExp; stopExample: string; areas: Record<string, RegExp> }> = {
  // "Stop if ...", "stop when ...", "Stop at ..." or a sentence starting with "Stop".
  en: { stop: /^\s*stop\b|\bstop (if|when|at)\b/i, stopExample: 'Stop if ...', areas: SAFETY_AREAS },
  // The English shape: a sentence that begins with "Pare" or "Interrompa", or "pare"/"interrompa" followed by se,
  // quando, caso, ao or "imediatamente se". Never "não pare" or "não interrompa" ("não pare de respirar").
  'pt-BR': {
    stop: /(?:^|[.!?;]\s+)\s*(?:pare|interrompa)(?!\p{L})|(?<!(?<!\p{L})não\s+)(?<!\p{L})(?:pare|interrompa)\s+(?:se|quando|caso|ao|imediatamente\s+se)(?!\p{L})/iu,
    stopExample: 'Pare se ...',
    areas: {
      'lumbar-load': pt('lombar|costas|coluna'),
      'elbow-load': pt('cotovelos?'),
      'wrist-load': pt('punhos?'),
      overhead: pt('ombros?'),
      'shoulder-extension-loaded': pt('ombros?'),
      'deep-knee-flexion': pt('joelhos?'),
      impact: pt('joelhos?|tornozelos?|articulações|articulação|pés|pé'),
    },
  },
};

/** The share of a text's words that the cues also use, from which it counts as a copy of them. */
const COPY_SHARE = 0.9;

const words = (text: string): string[] => text.toLowerCase().match(/[a-z0-9]+/g) ?? [];

const todayUtc = (): string => new Date().toISOString().slice(0, 10);

/** A real calendar date written YYYY-MM-DD ("2026-02-31" is not). */
const isRealDate = (v: unknown): v is string => isString(v) && DATE.test(v) && !Number.isNaN(Date.parse(v)) && new Date(v).toISOString().slice(0, 10) === v;

type Err = (field: string, message: string) => void;

const isString = (v: unknown): v is string => typeof v === 'string';
const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

const norm = (s: string): string => s.toLowerCase().replace(/[^a-z0-9]/g, '');

const sentences = (text: string): string[] =>
  text
    .split(/[.!?]+(?:\s+|$)/)
    .map((s) => s.trim())
    .filter(Boolean);

/** Whether the entry's roles make guidance mandatory. */
export const needsGuidance = (roles: unknown): boolean => Array.isArray(roles) && roles.some((r) => r === 'main' || r === 'secondary');

/** What the checks need to know about a bank entry (unknown values when malformed). */
export interface BankInfo {
  equipment: unknown;
  pattern: unknown;
  contra: unknown;
}

/** What validateGuidance needs to know about the entry it checks. */
interface Context {
  id: string;
  pattern: unknown;
  cues: unknown;
  contra: unknown;
  /** Every bank id with its equipment, pattern and contra tags. */
  bank: ReadonlyMap<string, BankInfo>;
  /**
   * The bank's language (`data/i18n/<language>/exercises.json` applied); English by default. safety-stop and safety-area
   * read the words of that language (`SAFETY_RULES`). no-template-cues reads English words only, so another language
   * leaves it out.
   */
  language?: Language;
}

const checkText = (value: unknown, field: string, max: number, err: Err): value is string => {
  if (!isString(value) || !value.trim()) {
    err(field, 'must be a non-empty string');
    return false;
  }
  if (value.length > max) err(field, `longer than ${max} characters`);
  if (MEDICAL_CLAIMS.test(value)) err(field, `reads as medical advice ("${value.match(MEDICAL_CLAIMS)?.[0]}")`);
  return true;
};

const checkList = (value: unknown, field: string, [min, max]: readonly [number, number], itemMax: number, err: Err): string[] => {
  if (!Array.isArray(value)) {
    err(field, 'must be an array');
    return [];
  }
  if (value.length < min || value.length > max) err(field, `needs ${min} to ${max} items, has ${value.length}`);
  const good: string[] = [];
  value.forEach((item, i) => {
    if (checkText(item, `${field}[${i}]`, itemMax, err)) good.push(item);
  });
  if (new Set(good.map(norm)).size !== good.length) err(field, 'contains duplicates');
  return good;
};

/** A real date as YYYY-MM-DD that is not in the future. */
function checkDate(value: unknown, field: string, err: Err): void {
  if (!isRealDate(value)) err(field, 'must be a real date as YYYY-MM-DD');
  else if (value > todayUtc()) err(field, 'must not be in the future');
}

function checkVideos(videos: unknown, err: Err): void {
  if (!Array.isArray(videos)) {
    err('videos', 'must be an array');
    return;
  }
  const seen = new Set<string>();
  videos.forEach((video, i) => {
    const f = `videos[${i}]`;
    if (!isObject(video)) {
      err(f, 'must be an object');
      return;
    }
    for (const key of Object.keys(video)) if (!VIDEO_FIELDS.includes(key)) err(`${f}.${key}`, 'unknown field');
    if (!isString(video.id) || !VIDEO_ID.test(video.id)) err(`${f}.id`, 'must be an 11-character YouTube id');
    else if (seen.has(video.id)) err(`${f}.id`, `duplicate video id ${video.id}`);
    else seen.add(video.id);
    for (const key of ['title', 'channel', 'verified_by']) {
      if (!isString(video[key]) || !String(video[key]).trim()) err(`${f}.${key}`, 'is required for a video');
    }
    if (isString(video.title) && video.title.length > LIMITS.videoTitle) err(`${f}.title`, `longer than ${LIMITS.videoTitle} characters`);
    if (isString(video.channel) && video.channel.length > LIMITS.videoChannel) err(`${f}.channel`, `longer than ${LIMITS.videoChannel} characters`);
    checkDate(video.verified_at, `${f}.verified_at`, err);
    if ('start_s' in video && !(Number.isInteger(video.start_s) && Number(video.start_s) >= 0 && Number(video.start_s) <= 7200))
      err(`${f}.start_s`, 'must be a whole number of seconds from 0 to 7200');
  });
}

/** Equipment and contra rules of the alternatives (all ids are known). */
function checkAlternativeKinds(alt: readonly string[], ctx: Context, err: Err): void {
  const infos = alt.map((id) => ctx.bank.get(id) as BankInfo);
  // Strict where the bank has a bodyweight exercise of the same pattern, portable gear is enough elsewhere.
  const hasBodyweightOption = [...ctx.bank].some(([id, b]) => id !== ctx.id && b.pattern === ctx.pattern && isBodyweight(b.equipment));
  if (hasBodyweightOption) {
    if (!infos.some((b) => isBodyweight(b.equipment))) err('alternatives', 'rule bodyweight-alternative: one alternative must need no equipment at all');
  } else if (!infos.some((b) => isPortable(b.equipment))) {
    err('alternatives', 'rule portable-alternative: this pattern has no bodyweight exercise, so one alternative must need only a mat, bands, a strap or a ball');
  }
  const contra = Array.isArray(ctx.contra) ? ctx.contra.map(String) : [];
  if (contra.length > 0 && !infos.some((b) => !(Array.isArray(b.contra) ? b.contra : []).some((t) => contra.includes(String(t))))) {
    err('alternatives', 'rule alternative-contra: one alternative must share no contra tag with this exercise');
  }
}

/** Errors for one entry's `guidance` (a missing one is reported by the caller when the roles need it). */
export function validateGuidance(guidance: unknown, ctx: Context, err: Err): void {
  const e: Err = (field, message) => err(`guidance.${field}`, message);
  if (!isObject(guidance)) {
    err('guidance', 'must be an object');
    return;
  }
  for (const key of Object.keys(guidance)) if (!GUIDANCE_FIELDS.includes(key)) e(key, 'unknown field');
  for (const key of REQUIRED_FIELDS) if (!(key in guidance)) e(key, 'missing');

  if ('status' in guidance && !GUIDANCE_STATUSES.includes(String(guidance.status))) e('status', `must be one of ${GUIDANCE_STATUSES.join(', ')}`);
  if ('needs_review' in guidance && guidance.needs_review !== true) e('needs_review', 'must be true when present (omit it otherwise)');
  if (guidance.status === 'reviewed') {
    // A reviewed entry says who reviewed it and when, and has no line left to check.
    if (!isString(guidance.reviewed_by) || !guidance.reviewed_by.trim()) e('reviewed_by', 'rule reviewed-accountability: status reviewed needs reviewed_by');
    if (!('reviewed_at' in guidance)) e('reviewed_at', 'rule reviewed-accountability: status reviewed needs reviewed_at');
    if (guidance.needs_review === true) e('status', 'rule reviewed-accountability: cannot be reviewed while needs_review is set');
  }
  if ('reviewed_at' in guidance) checkDate(guidance.reviewed_at, 'reviewed_at', e);
  if ('reviewed_by' in guidance && guidance.status !== 'reviewed') e('reviewed_by', 'only for status reviewed');

  if ('summary' in guidance) checkText(guidance.summary, 'summary', LIMITS.summary, e);
  if ('setup' in guidance) checkList(guidance.setup, 'setup', COUNTS.setup, LIMITS.setupItem, e);
  if ('steps' in guidance) checkList(guidance.steps, 'steps', COUNTS.steps, LIMITS.stepsItem, e);
  if ('mistakes' in guidance) checkList(guidance.mistakes, 'mistakes', COUNTS.mistakes, LIMITS.mistakesItem, e);
  if ('breathing' in guidance) checkText(guidance.breathing, 'breathing', LIMITS.breathing, e);
  const safety = 'safety' in guidance && checkText(guidance.safety, 'safety', LIMITS.safety, e) ? guidance.safety : null;
  if ('find_it' in guidance) checkText(guidance.find_it, 'find_it', LIMITS.find_it, e);
  if ('search_terms' in guidance) checkList(guidance.search_terms, 'search_terms', COUNTS.search_terms, LIMITS.searchTerm, e);

  // An entry that carries a contra tag says when to stop and names the body area of each tag.
  const contra = Array.isArray(ctx.contra) ? ctx.contra.map(String) : [];
  const language = ctx.language ?? 'en';
  const rules = SAFETY_RULES[language];
  if (safety !== null && contra.length > 0) {
    if (!rules.stop.test(safety)) e('safety', `rule safety-stop: an exercise with contra tags must say when to stop ("${rules.stopExample}")`);
    for (const tag of contra) {
      const area = rules.areas[tag];
      if (area === undefined) e('safety', `rule safety-area: no body area is known for the contra tag "${tag}"`);
      else if (!area.test(safety)) e('safety', `rule safety-area: the safety line must name the body area of "${tag}"`);
    }
  }

  // Guidance adds to the cues; it does not repeat the three-sentence template or nearly all its words.
  if (language === 'en' && isString(ctx.cues)) {
    const cueLines = new Set(sentences(ctx.cues).map(norm));
    const cueWords = new Set(words(ctx.cues));
    const repeats = (text: string): boolean => {
      const own = sentences(text);
      if (own.length === 0) return false;
      if (own.every((s) => cueLines.has(norm(s)))) return true;
      const w = words(text);
      return w.length > 0 && w.filter((x) => cueWords.has(x)).length / w.length >= COPY_SHARE;
    };
    const texts: [string, unknown][] = [
      ['summary', guidance.summary],
      ...['setup', 'steps'].flatMap((f) => (Array.isArray(guidance[f]) ? (guidance[f] as unknown[]).map((t, i): [string, unknown] => [`${f}[${i}]`, t]) : [])),
    ];
    for (const [field, text] of texts) {
      if (isString(text) && repeats(text)) e(field, `rule no-template-cues: "${text}" only repeats the cues`);
    }
  }

  if ('alternatives' in guidance) {
    const alt = guidance.alternatives;
    if (!Array.isArray(alt) || !alt.every(isString)) {
      e('alternatives', 'must be an array of bank ids');
    } else {
      const [min, max] = COUNTS.alternatives;
      if (alt.length < min || alt.length > max) e('alternatives', `needs ${min} to ${max} items, has ${alt.length}`);
      if (new Set(alt).size !== alt.length) e('alternatives', 'contains duplicates');
      for (const id of alt) {
        if (id === ctx.id) e('alternatives', 'lists the exercise itself');
        else if (!ctx.bank.has(id)) e('alternatives', `unknown bank id "${id}"`);
      }
      if (alt.every((id) => ctx.bank.has(id))) checkAlternativeKinds(alt, ctx, e);
    }
  }

  if ('videos' in guidance) checkVideos(guidance.videos, e);
}
