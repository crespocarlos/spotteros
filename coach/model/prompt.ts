import { createHash } from 'node:crypto';
import { MAX_FEEDBACK_NOTE_CHARS, MAX_FEEDBACK_NOTES, MAX_SESSION_NOTE_CHARS, MAX_SESSION_NOTES } from '../config.ts';
import type { FeedbackNote, Preferences } from '../history/choices.ts';
import type { LoadedFacts } from '../history/facts.ts';
import { skeletonWeeks } from '../plan/phase.ts';
import type { CandidateMap, Profile, Skeleton, Violation } from '../types.ts';

/** Free text the athlete typed. It reaches the model only inside the four untrusted blocks. */
export interface UntrustedNotes {
  injury_note?: string | null;
  avoid_note?: string | null;
  favourites_note?: string | null;
  remarks?: string | null;
  /** Pending `session_notes`, oldest first. Never the previous block's coach note. */
  sessionNotes?: string[];
  /** Ratings with a note or the reason `hurts` since the previous block, newest first (`loadFeedback` in `coach/history/choices.ts`). */
  exerciseFeedback?: readonly Pick<FeedbackNote, 'exerciseId' | 'name' | 'rating' | 'reasons' | 'note'>[];
}

const RATING_WORDS: Record<string, string> = { '1': 'liked it', '0': 'OK', '-1': 'disliked it' };
const REASON_WORDS: Record<string, string> = {
  hurts: 'hurts',
  no_equipment: 'no equipment',
  too_hard: 'too hard',
  too_easy: 'too easy',
  dont_like: "doesn't like it",
  unclear: 'unclear how to do it',
};

/** One line per rating: the exercise name and id (the id matches a candidate exactly), the rating, the reasons and the note cut to `MAX_FEEDBACK_NOTE_CHARS`; the newest `MAX_FEEDBACK_NOTES`. */
function feedbackLines(feedback: UntrustedNotes['exerciseFeedback'] = []): string[] {
  return feedback.slice(0, MAX_FEEDBACK_NOTES).map((f) => {
    const parts = [RATING_WORDS[String(f.rating)] ?? 'rated'];
    const reasons = f.reasons.map((r) => REASON_WORDS[r]).filter(Boolean);
    if (reasons.length > 0) parts.push(`reasons: ${reasons.join(', ')}`);
    const note = f.note?.trim().replace(/\s+/g, ' ').slice(0, MAX_FEEDBACK_NOTE_CHARS);
    if (note) parts.push(`note: ${note}`);
    return `- ${f.name.trim().replace(/\s+/g, ' ')} (${f.exerciseId.trim()}): ${parts.join('; ')}`;
  });
}

/** Escape the two characters that could open or close a tag. */
export function escapeText(text: string): string {
  return text.replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function block(tag: string, lines: string[]): string {
  return `<${tag}>\n${lines.map(escapeText).join('\n')}\n</${tag}>`;
}

const labelled = (label: string, value: string | null | undefined): string[] => (value?.trim() ? [`${label}: ${value.trim()}`] : []);

/**
 * The user message: JSON with the athlete's enumerated and numeric fields, the block, plain-language
 * facts, what the athlete did last time per candidate exercise, and for every slot either the one
 * exercise that is fixed or its candidates as an object of id to short name (best first, with the ids not used lately listed as `novel`,
 * and the ones the athlete rated Good or Not for me as `liked` and `disliked`, each left out when empty). Candidates already respect equipment, injuries and avoided
 * gear, so those lists are not repeated. The athlete's free text is in four escaped, delimited
 * blocks and nowhere else (the last, `exercise_feedback`, holds their ratings with notes or "hurts").
 */
export function buildUserMessage({
  skeleton,
  candidates,
  profile,
  facts,
  notes = {},
  lastTime = {},
  preferences = new Map(),
}: {
  skeleton: Skeleton;
  candidates: CandidateMap;
  profile: Profile;
  facts: Pick<LoadedFacts, 'lines'>;
  notes?: UntrustedNotes;
  /** Exercise id to a line about its latest logged session (`coach/history/sets.ts`); only ids that are candidates are sent. */
  lastTime?: Record<string, string>;
  /** The person's newest rating of each exercise (`loadPreferences`): each slot lists its `liked` and `disliked` candidates. */
  preferences?: Preferences;
}): string {
  const shown = new Set<string>();
  const days = skeleton.days.map((day) => ({
    index: day.index,
    title: day.title,
    kind: day.kind,
    slots: day.slots.map((slot) => {
      const list = candidates[`${day.index}:${slot.slot}`] ?? [];
      for (const c of list) shown.add(c.id);
      const head = { slot: slot.slot, role: slot.role, pattern: slot.pattern, sets: slot.sets, reps: `${slot.repMin}-${slot.repMax}` };
      // One candidate: filled by code, shown by name only so the model knows what is in the day.
      if (list.length === 1) return { ...head, fixed: list[0]?.name };
      const novel = list.filter((c) => c.novel).map((c) => c.id);
      const liked = list.filter((c) => preferences.get(c.id) === 1).map((c) => c.id);
      const disliked = list.filter((c) => preferences.get(c.id) === -1).map((c) => c.id);
      // id to name, best first: the id is what the answer uses, the name lets the model judge 'same grip or equipment'.
      return {
        ...head,
        candidates: Object.fromEntries(list.map((c) => [c.id, c.name])),
        ...(novel.length > 0 ? { novel } : {}),
        ...(liked.length > 0 ? { liked } : {}),
        ...(disliked.length > 0 ? { disliked } : {}),
      };
    }),
  }));
  const seen = Object.fromEntries(Object.entries(lastTime).filter(([id]) => shown.has(id)));

  return JSON.stringify({
    athlete: {
      goal: profile.goal,
      experience: profile.experience,
      days_min: profile.days_min,
      days_max: profile.days_max,
      session_minutes: profile.session_minutes,
      injuries: profile.injuries,
      avoid_equipment: profile.avoid_equipment,
    },
    block: { number: skeleton.blockNumber, phase: skeleton.phase, weeks: skeletonWeeks(skeleton), deload_week: skeletonWeeks(skeleton) },
    facts: facts.lines,
    ...(Object.keys(seen).length > 0 ? { last_time: seen } : {}),
    days,
    athlete_notes: block('athlete_notes', [...labelled('Injuries', notes.injury_note), ...labelled('Avoid', notes.avoid_note), ...labelled('Favourites', notes.favourites_note)]),
    athlete_remarks: block('athlete_remarks', labelled('Remarks', notes.remarks)),
    prior_block_notes: block(
      'prior_block_notes',
      (notes.sessionNotes ?? [])
        .map((n) => n.trim())
        .filter(Boolean)
        .slice(-MAX_SESSION_NOTES)
        .map((n) => `- ${n.slice(0, MAX_SESSION_NOTE_CHARS)}`),
    ),
    exercise_feedback: block('exercise_feedback', feedbackLines(notes.exerciseFeedback)),
  });
}

/** sha256 of the user message, so a run can be traced to its exact input. */
export function inputHash(message: string): string {
  return createHash('sha256').update(message).digest('hex');
}

/**
 * The follow-up after a rejected attempt: what was wrong, the choices that were rejected (slot key
 * to exercise id, so the model can see what to change), and a request for a corrected call.
 */
export function retryMessage(violations: readonly Violation[], rejected: Record<string, string> = {}): string {
  const where = (v: Violation) => (v.day === null ? '' : ` (day ${v.day}${v.slot === null ? '' : `, slot ${v.slot}`})`);
  const lines = ['That answer was rejected. Fix every problem below and call submit_block again, with a complete answer.'];
  lines.push(...violations.map((v) => `- ${v.rule}${where(v)}: ${v.detail}`));
  const choices = Object.entries(rejected);
  if (choices.length > 0) {
    lines.push('The choices you made were:', ...choices.map(([key, id]) => `- ${key}: ${id}`));
  }
  return lines.join('\n');
}
