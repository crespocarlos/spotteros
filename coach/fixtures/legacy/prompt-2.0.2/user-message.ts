import { DEFAULT_BLOCK_WEEKS } from '../../../../lib/schedule/weeks.ts';
import { MAX_SESSION_NOTE_CHARS, MAX_SESSION_NOTES } from '../../../config.ts';
import type { LoadedFacts } from '../../../history/facts.ts';
import type { UntrustedNotes } from '../../../model/prompt.ts';
import { escapeText } from '../../../model/prompt.ts';
import type { CandidateMap, Profile, Skeleton } from '../../../types.ts';

/**
 * The user message as it was before `coach-3.0.0` (commit 87abf3a): the whole equipment list, a summary line that
 * repeats the athlete object, every candidate as an object with its name, and an `anchor` flag. Kept only so
 * `coach:eval --prompt-a before` compares the old prompt as it was sent, and so a test can hold the new message to
 * its size. Do not use it for a real run.
 */
export function legacyUserMessage({
  skeleton,
  candidates,
  profile,
  facts,
  notes = {},
}: {
  skeleton: Skeleton;
  candidates: CandidateMap;
  profile: Profile;
  facts: Pick<LoadedFacts, 'lines'>;
  notes?: UntrustedNotes;
}): string {
  const block = (tag: string, lines: string[]) => `<${tag}>\n${lines.map(escapeText).join('\n')}\n</${tag}>`;
  const labelled = (label: string, value: string | null | undefined): string[] => (value?.trim() ? [`${label}: ${value.trim()}`] : []);
  const days = skeleton.days.map((day) => ({
    index: day.index,
    title: day.title,
    kind: day.kind,
    slots: day.slots.map((slot) => ({
      slot: slot.slot,
      role: slot.role,
      pattern: slot.pattern,
      sets: slot.sets,
      reps: `${slot.repMin}-${slot.repMax}`,
      candidates: (candidates[`${day.index}:${slot.slot}`] ?? []).map((c) => ({ id: c.id, name: c.name, novel: c.novel, anchor: c.anchor })),
    })),
  }));
  const summary = [
    `${profile.experience} lifter, goal ${profile.goal}`,
    profile.days_min === profile.days_max ? `${profile.days_min} days a week` : `${profile.days_min} to ${profile.days_max} days a week`,
    `${profile.session_minutes}-minute sessions`,
    profile.injuries.length > 0 ? `injuries: ${profile.injuries.join(', ')}` : 'no injuries listed',
  ].join('; ');
  return JSON.stringify({
    athlete: {
      goal: profile.goal,
      experience: profile.experience,
      days_min: profile.days_min,
      days_max: profile.days_max,
      session_minutes: profile.session_minutes,
      injuries: profile.injuries,
      equipment: profile.equipment,
      avoid_equipment: profile.avoid_equipment,
      summary,
    },
    block: { number: skeleton.blockNumber, phase: skeleton.phase, weeks: DEFAULT_BLOCK_WEEKS, deload_week: DEFAULT_BLOCK_WEEKS },
    facts: facts.lines,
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
  });
}
