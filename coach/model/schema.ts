import { FLAG_CODES, MAX_BRIEF_CHARS, MAX_FLAG_CHARS, MAX_FLAGS, MAX_NOTE_CHARS } from '../config.ts';
import type { CandidateMap, Violation } from '../types.ts';

export const TOOL_NAME = 'submit_block';

export interface ToolDefinition {
  name: string;
  description: string;
  input_schema: Record<string, unknown>;
}

/** Slots the model chooses for: more than one candidate. */
export function choiceKeys(candidates: CandidateMap): string[] {
  return Object.entries(candidates)
    .filter(([, list]) => list.length > 1)
    .map(([key]) => key);
}

/** Every day index that has at least one slot, in order. */
export function dayIndexes(candidates: CandidateMap): number[] {
  return [...new Set(Object.keys(candidates).map((k) => Number(k.split(':')[0])))].sort((a, b) => a - b);
}

/**
 * The `submit_block` tool, built per run from the candidates. `choices` has one required property
 * per slot with more than one candidate, an enum of that slot's candidate ids, so the model cannot
 * name an exercise outside the list. Single-candidate slots are filled by code and are not asked.
 */
export function buildToolSchema(candidates: CandidateMap): ToolDefinition {
  const keys = choiceKeys(candidates);
  const days = dayIndexes(candidates);
  const properties: Record<string, unknown> = {};
  for (const key of keys) {
    properties[key] = { type: 'string', enum: (candidates[key] ?? []).map((c) => c.id) };
  }
  return {
    name: TOOL_NAME,
    description: 'Submit the training block: one exercise id for every slot listed in choices, a short brief for every session, a note for the block, and flags for anything you could not satisfy.',
    input_schema: {
      type: 'object',
      additionalProperties: false,
      required: ['days', 'choices', 'coach_note', 'flags'],
      properties: {
        days: {
          type: 'array',
          minItems: days.length,
          maxItems: days.length,
          items: {
            type: 'object',
            additionalProperties: false,
            required: ['index', 'coach_brief'],
            properties: {
              index: { type: 'integer', enum: days },
              coach_brief: { type: 'string', maxLength: MAX_BRIEF_CHARS },
            },
          },
        },
        choices: { type: 'object', additionalProperties: false, ...(keys.length > 0 ? { required: keys } : {}), properties },
        coach_note: { type: 'string', maxLength: MAX_NOTE_CHARS },
        flags: {
          type: 'array',
          maxItems: MAX_FLAGS,
          items: {
            type: 'object',
            additionalProperties: false,
            required: ['code', 'message'],
            properties: {
              code: { type: 'string', enum: [...FLAG_CODES] },
              message: { type: 'string', maxLength: MAX_FLAG_CHARS },
            },
          },
        },
      },
    },
  };
}

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/** The parsed, checked model answer. */
export interface ToolInput {
  days: { index: number; coach_brief: string }[];
  choices: Record<string, string>;
  coach_note: string;
  flags: { code: string; message: string }[];
}

/**
 * Check a model answer against the same rules as the tool schema, by hand: the API does not
 * enforce `enum`, `maxLength` or `required` strictly. Returns one `schema` violation per problem.
 */
export function checkToolInput(input: unknown, candidates: CandidateMap): Violation[] {
  const out: Violation[] = [];
  const bad = (detail: string, day: number | null = null, slot: number | null = null) => out.push({ rule: 'schema', severity: 'hard', day, slot, detail });

  if (!isObject(input)) {
    bad('the answer is not an object');
    return out;
  }
  for (const key of Object.keys(input)) {
    if (!['days', 'choices', 'coach_note', 'flags'].includes(key)) bad(`unexpected key "${key}"`);
  }

  const days = dayIndexes(candidates);
  if (!Array.isArray(input.days)) {
    bad('days must be an array');
  } else {
    const seen = new Set<number>();
    for (const item of input.days) {
      if (!isObject(item)) {
        bad('a days entry is not an object');
        continue;
      }
      for (const key of Object.keys(item)) if (!['index', 'coach_brief'].includes(key)) bad(`unexpected key "${key}" in a days entry`);
      const { index, coach_brief: brief } = item;
      if (typeof index !== 'number' || !Number.isInteger(index) || !days.includes(index)) {
        bad(`day index ${String(index)} is not one of ${days.join(', ')}`);
        continue;
      }
      if (seen.has(index)) bad(`day index ${index} appears more than once`, index);
      seen.add(index);
      if (typeof brief !== 'string') bad(`the brief for day ${index} must be a string`, index);
      else if (brief.length > MAX_BRIEF_CHARS) bad(`the brief for day ${index} is ${brief.length} characters; at most ${MAX_BRIEF_CHARS}`, index);
      else if (sanitizeText(brief, MAX_BRIEF_CHARS) === '') bad(`the brief for day ${index} is empty once markup and links are removed`, index);
    }
    for (const day of days) if (!seen.has(day)) bad(`day ${day} has no brief`, day);
  }

  const keys = choiceKeys(candidates);
  if (!isObject(input.choices)) {
    bad('choices must be an object');
  } else {
    for (const key of Object.keys(input.choices)) if (!keys.includes(key)) bad(`choices has "${key}", which is not a slot to choose for`);
    for (const key of keys) {
      const [day, slot] = key.split(':').map(Number) as [number, number];
      const value = input.choices[key];
      if (value === undefined) bad(`slot ${key} has no choice`, day, slot);
      else if (typeof value !== 'string') bad(`the choice for slot ${key} must be a string`, day, slot);
      else if (!(candidates[key] ?? []).some((c) => c.id === value)) bad(`"${value}" is not a candidate for slot ${key}`, day, slot);
    }
  }

  if (typeof input.coach_note !== 'string') bad('coach_note must be a string');
  else if (input.coach_note.length > MAX_NOTE_CHARS) bad(`coach_note is ${input.coach_note.length} characters; at most ${MAX_NOTE_CHARS}`);
  else if (sanitizeText(input.coach_note, MAX_NOTE_CHARS) === '') bad('coach_note is empty once markup and links are removed');

  if (!Array.isArray(input.flags)) {
    bad('flags must be an array');
  } else {
    if (input.flags.length > MAX_FLAGS) bad(`at most ${MAX_FLAGS} flags`);
    for (const flag of input.flags) {
      if (!isObject(flag)) {
        bad('a flag is not an object');
        continue;
      }
      for (const key of Object.keys(flag)) if (!['code', 'message'].includes(key)) bad(`unexpected key "${key}" in a flag`);
      if (typeof flag.code !== 'string' || !(FLAG_CODES as readonly string[]).includes(flag.code)) bad(`flag code ${String(flag.code)} is not one of ${FLAG_CODES.join(', ')}`);
      if (typeof flag.message !== 'string') bad('a flag message must be a string');
      else if (flag.message.length > MAX_FLAG_CHARS) bad(`a flag message is ${flag.message.length} characters; at most ${MAX_FLAG_CHARS}`);
    }
  }
  return out;
}

/**
 * Text the model wrote, made safe to show: tags, markdown links, `scheme:` links, web addresses and
 * control characters are removed (a link keeps its label), then the length is capped. A comparison
 * such as "RPE < 8 and rest > 60 s" is kept: only tag-shaped text counts as markup.
 */
export function sanitizeText(text: string, maxChars: number): string {
  const cleaned = text
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/!?\[([^\]\n]*)\]\((?:[^()\n]|\([^()\n]*\))*\)/g, '$1')
    .replace(/<\/?[a-z!][^>]*(?:>|$)/gi, ' ')
    .replace(/\b[a-z][a-z0-9+.-]{1,20}:\/\/\S+/gi, ' ')
    .replace(/\b(?:javascript|data|vbscript|mailto|file):\S+/gi, ' ')
    .replace(/\bwww\.\S+/gi, ' ')
    .replace(/\b(?:[a-z0-9-]+\.)+(?:com|org|net|io|co|app|dev|me|info|xyz|example|ly|gg|ai)\b\S*/gi, ' ')
    // biome-ignore lint/suspicious/noControlCharactersInRegex: stripping control characters from model text is the point
    .replace(/[\u0000-\u0008\u000b-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e]/g, ' ')
    .replace(/[ \t]+/g, ' ')
    .replace(/ *\n */g, '\n')
    .trim();
  if (cleaned.length <= maxChars) return cleaned;
  return `${cleaned.slice(0, maxChars - 1).trimEnd()}…`;
}
