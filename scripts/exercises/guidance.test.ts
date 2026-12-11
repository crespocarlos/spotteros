import assert from 'node:assert/strict';
import test from 'node:test';
import { COUNTS, GUIDANCE_FIELDS, isBodyweight, isPortable, LIMITS, needsGuidance, OPTIONAL_GUIDANCE_FIELDS, SAFETY_AREAS, SAFETY_RULES } from './guidance.ts';
import { validateBank } from './validate.ts';
import vocab from './vocab.ts';

const KEYS = ['dumbbells', 'adjustable_bench', 'barbell', 'floor_mat', 'resistance_bands'];

const guidance = (): Record<string, unknown> => ({
  status: 'draft',
  summary: 'A chest press on the bench that also works the front of the shoulders and the triceps.',
  setup: ['Set the bench to a low incline and pick up the dumbbells.', 'Sit back, feet flat on the floor, and bring the weights to your shoulders.'],
  steps: ['Press the weights up until your arms are straight.', 'Pause for a moment with the weights over your chest.', 'Lower slowly until the weights are level with your chest.'],
  mistakes: ['Letting the elbows flare wide.', 'Bouncing the weights off the chest.'],
  breathing: 'Breathe in on the way down and out as you press.',
  safety: 'Stop if you feel sharp pain. Choose a weight you can control.',
  find_it: 'Free-weight area: a bench with an adjustable back pad, next to the dumbbell rack.',
  search_terms: ['incline dumbbell press'],
  alternatives: ['push-up'],
  videos: [],
});

/** Today as the validator sees it (UTC), shifted by some days. */
const day = (offset: number): string => new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);

const entry = (patch: Record<string, unknown> = {}): Record<string, unknown> => ({
  id: 'incline-db-bench-press',
  name: 'Incline Dumbbell Bench Press',
  aliases: [],
  pattern: 'horizontal-push',
  primary: ['Chest'],
  secondary: ['Front-Delts', 'Triceps'],
  equipment: ['dumbbells', 'adjustable_bench'],
  roles: ['secondary', 'accessory'],
  fatigue: 2,
  unilateral: false,
  variation: ['incline', 'dumbbell'],
  contra: [],
  cues: 'Bench at about 30 degrees. Elbows roughly 45 degrees from the torso. Press without flaring.',
  video_id: null,
  guidance: guidance(),
  ...patch,
});

/** An equipment-free exercise with no guidance of its own: the alternative the entry points to. */
const freePushUp = (): Record<string, unknown> => {
  const e = entry({ id: 'push-up', name: 'Push-up', equipment: [], roles: ['accessory'] });
  delete e.guidance;
  return e;
};

/** Errors of the entry with a patch applied to its guidance (the bank also holds a push-up for the alternatives). */
const errorsWith = (patch: Record<string, unknown>, entryPatch: Record<string, unknown> = {}): string[] =>
  validateBank([entry({ guidance: { ...guidance(), ...patch }, ...entryPatch }), freePushUp()], KEYS);
const has = (errors: string[], field: string, text?: string): boolean =>
  errors.some((e) => e.startsWith('incline-db-bench-press: guidance.') && e.includes(`guidance.${field}`) && (text === undefined || e.includes(text)));

test('a complete guidance object passes', () => {
  assert.deepEqual(errorsWith({}), []);
});

test('guidance-required: a main or secondary entry without guidance is rejected, an accessory is not', () => {
  const noGuidance = (roles: string[]) => {
    const e = entry({ roles });
    delete e.guidance;
    return validateBank([e, freePushUp()], KEYS);
  };
  assert.ok(noGuidance(['main']).some((m) => m.includes('guidance-required')));
  assert.ok(noGuidance(['secondary', 'accessory']).some((m) => m.includes('guidance-required')));
  assert.deepEqual(noGuidance(['accessory']), []);
  assert.deepEqual(noGuidance(['isolation', 'core']), []);
  assert.equal(needsGuidance(['accessory', 'main']), true);
});

test('complete when present: every field is required and an unknown one is rejected', () => {
  for (const key of GUIDANCE_FIELDS.filter((f) => !OPTIONAL_GUIDANCE_FIELDS.includes(f))) {
    const g = guidance();
    delete g[key];
    assert.ok(has(validateBank([entry({ guidance: g }), freePushUp()], KEYS), key, 'missing'), `${key} should be required`);
  }
  assert.ok(has(errorsWith({ tempo: '3-1-1' }), 'tempo', 'unknown field'));
  assert.ok(has(errorsWith({ status: 'final' }), 'status'));
  assert.ok(has(errorsWith({ needs_review: false }), 'needs_review'));
  assert.deepEqual(errorsWith({ needs_review: true }), []);
});

test('size limits: summary, breathing, safety, find_it and every list item', () => {
  assert.ok(has(errorsWith({ summary: 'a'.repeat(LIMITS.summary + 1) }), 'summary', 'longer than'));
  assert.deepEqual(errorsWith({ summary: 'a'.repeat(LIMITS.summary) }), []);
  assert.ok(has(errorsWith({ breathing: 'b'.repeat(LIMITS.breathing + 1) }), 'breathing', 'longer than'));
  assert.ok(has(errorsWith({ safety: 'Stop if you feel sharp pain. '.repeat(5) }), 'safety', 'longer than'));
  assert.ok(has(errorsWith({ find_it: 'f'.repeat(LIMITS.find_it + 1) }), 'find_it', 'longer than'));
  assert.ok(has(errorsWith({ setup: ['s'.repeat(LIMITS.setupItem + 1), 'second step'] }), 'setup[0]', 'longer than'));
  assert.ok(has(errorsWith({ steps: ['a'.repeat(LIMITS.stepsItem + 1), 'two', 'three'] }), 'steps[0]', 'longer than'));
  assert.ok(has(errorsWith({ mistakes: ['m'.repeat(LIMITS.mistakesItem + 1), 'two'] }), 'mistakes[0]', 'longer than'));
  assert.ok(has(errorsWith({ summary: '' }), 'summary', 'non-empty'));
});

test('item counts: setup 2-5, steps 3-6, mistakes 2-3, search_terms 1-5, alternatives 1-4', () => {
  const items = (n: number) => Array.from({ length: n }, (_, i) => `Item number ${'x'.repeat(i + 1)}`);
  for (const [field, [min, max]] of Object.entries(COUNTS)) {
    if (field === 'alternatives') continue;
    assert.ok(has(errorsWith({ [field]: items(min - 1) }), field, 'needs'), `${field} below ${min}`);
    assert.ok(has(errorsWith({ [field]: items(max + 1) }), field, 'needs'), `${field} above ${max}`);
    assert.ok(!has(errorsWith({ [field]: items(min) }), field, 'needs'));
    assert.ok(!has(errorsWith({ [field]: items(max) }), field, 'needs'));
  }
  assert.ok(has(errorsWith({ search_terms: ['x'.repeat(LIMITS.searchTerm + 1)] }), 'search_terms[0]', 'longer than'));
  assert.ok(has(errorsWith({ steps: ['Same step here.', 'same step here', 'A third step.'] }), 'steps', 'duplicates'));
});

test('alternatives: bank ids only, not the exercise itself, a count of 1 to 4', () => {
  assert.ok(has(errorsWith({ alternatives: ['no-such-exercise'] }), 'alternatives', 'unknown bank id'));
  assert.ok(has(errorsWith({ alternatives: ['incline-db-bench-press', 'push-up'] }), 'alternatives', 'itself'));
  assert.ok(has(errorsWith({ alternatives: ['push-up', 'push-up'] }), 'alternatives', 'duplicates'));
  assert.ok(has(errorsWith({ alternatives: [] }), 'alternatives', 'needs 1 to 4'));
  assert.ok(has(errorsWith({ alternatives: 'push-up' }), 'alternatives', 'array of bank ids'));
});

/** A bank entry with no guidance of its own, to point an alternative at. */
const other = (patch: Record<string, unknown>): Record<string, unknown> => {
  const e = entry({ roles: ['accessory'], ...patch });
  delete e.guidance;
  return e;
};

test('bodyweight-alternative: where the bank has a bodyweight exercise of the pattern, one alternative needs no equipment at all', () => {
  const run = (alternatives: string[]) =>
    validateBank(
      [
        entry({ guidance: { ...guidance(), alternatives } }),
        freePushUp(),
        other({ id: 'dumbbell-press', name: 'Dumbbell Press' }),
        other({ id: 'band-press', name: 'Band Press', equipment: ['resistance_bands'] }),
      ],
      KEYS,
    );
  assert.ok(has(run(['dumbbell-press']), 'alternatives', 'bodyweight-alternative'));
  assert.ok(has(run(['band-press']), 'alternatives', 'bodyweight-alternative'), 'a band is portable, not bodyweight');
  assert.deepEqual(run(['band-press', 'push-up']), []);
});

test('portable-alternative: where the pattern has no bodyweight exercise, a mat, bands, a strap or a ball is enough', () => {
  const pull = (patch: Record<string, unknown> = {}) => ({ pattern: 'horizontal-pull', primary: ['Lats'], secondary: ['Biceps'], variation: ['row'], ...patch });
  const run = (alternatives: string[]) =>
    validateBank(
      [
        entry({ ...pull(), guidance: { ...guidance(), alternatives } }),
        freePushUp(),
        other({ ...pull(), id: 'gym-pull', name: 'Gym Pull' }),
        other({ ...pull(), id: 'band-pull', name: 'Band Pull', equipment: ['resistance_bands'] }),
      ],
      KEYS,
    );
  assert.ok(has(run(['gym-pull']), 'alternatives', 'portable-alternative'));
  assert.deepEqual(run(['band-pull']), []);
  assert.equal(isBodyweight([]), true);
  assert.equal(isBodyweight(['floor_mat']), false);
  assert.equal(isPortable(['floor_mat', 'resistance_bands']), true);
  assert.equal(isPortable(['barbell']), false);
});

test('alternative-contra: at least one alternative shares no contra tag with the exercise', () => {
  const run = (alternatives: string[], contra: string[]) =>
    validateBank(
      [
        entry({ contra, guidance: { ...guidance(), alternatives, safety: 'Stop if you feel sharp pain in the wrist.' } }),
        freePushUp(),
        other({ id: 'wrist-press', name: 'Wrist Press', contra: ['wrist-load'] }),
      ],
      KEYS,
    );
  const wrist = freePushUp();
  wrist.contra = ['wrist-load'];
  const bank = (alternatives: string[]) =>
    validateBank([entry({ contra: ['wrist-load'], guidance: { ...guidance(), alternatives, safety: 'Stop if you feel sharp pain in the wrist.' } }), wrist], KEYS);
  assert.ok(has(bank(['push-up']), 'alternatives', 'alternative-contra'));
  assert.ok(has(run(['wrist-press'], ['wrist-load']), 'alternatives', 'alternative-contra'));
  assert.deepEqual(run(['push-up', 'wrist-press'], ['wrist-load']), []);
  assert.deepEqual(run(['wrist-press', 'push-up'], []), [], 'an exercise with no contra tag has nothing to share');
});

const video = (patch: Record<string, unknown> = {}) => ({
  id: 'dQw4w9WgXcQ',
  title: 'Incline dumbbell press form',
  channel: 'Some Channel',
  verified_by: 'carlos',
  verified_at: '2026-01-15',
  ...patch,
});

test('videos: id, title, channel, verified_by and verified_at are required', () => {
  assert.deepEqual(errorsWith({ videos: [video()] }), []);
  assert.deepEqual(errorsWith({ videos: [video({ start_s: 42 })] }), []);
  for (const key of ['id', 'title', 'channel', 'verified_by', 'verified_at']) {
    const v: Record<string, unknown> = video();
    delete v[key];
    assert.ok(has(errorsWith({ videos: [v] }), `videos[0].${key}`), `${key} should be required`);
  }
  assert.ok(has(errorsWith({ videos: [video({ title: ' ' })] }), 'videos[0].title'));
});

test('videos: ids are valid and unique per exercise, dates are real, extra fields are rejected', () => {
  assert.ok(has(errorsWith({ videos: [video({ id: 'short' })] }), 'videos[0].id', '11-character'));
  assert.ok(has(errorsWith({ videos: [video({ id: 'https://youtu.be/abcdefg' })] }), 'videos[0].id'));
  assert.ok(has(errorsWith({ videos: [video(), video({ title: 'Another' })] }), 'videos[1].id', 'duplicate'));
  assert.deepEqual(errorsWith({ videos: [video(), video({ id: 'abcdefghijk' })] }), []);
  assert.ok(has(errorsWith({ videos: [video({ verified_at: '2026-13-45' })] }), 'videos[0].verified_at'));
  assert.ok(has(errorsWith({ videos: [video({ verified_at: '2026-02-31' })] }), 'videos[0].verified_at', 'real date'));
  assert.ok(has(errorsWith({ videos: [video({ verified_at: day(2) })] }), 'videos[0].verified_at', 'future'));
  assert.deepEqual(errorsWith({ videos: [video({ verified_at: day(0) })] }), [], 'today is allowed');
  assert.ok(has(errorsWith({ videos: [video({ verified_at: 'yesterday' })] }), 'videos[0].verified_at'));
  assert.ok(has(errorsWith({ videos: [video({ start_s: -1 })] }), 'videos[0].start_s'));
  assert.ok(has(errorsWith({ videos: [video({ views: 3 })] }), 'videos[0].views', 'unknown field'));
  assert.ok(has(errorsWith({ videos: 'x' }), 'videos', 'array'));
});

test('no-template-cues: guidance that only repeats the cues is rejected, and the error names the field it came from', () => {
  const cues = 'Bench at about 30 degrees. Elbows roughly 45 degrees from the torso. Press without flaring.';
  assert.ok(has(errorsWith({ steps: ['Bench at about 30 degrees.', 'Elbows roughly 45 degrees from the torso.', 'Press without flaring.'] }), 'steps[0]', 'no-template-cues'));
  assert.ok(has(errorsWith({ summary: cues }), 'summary', 'no-template-cues'));
  assert.ok(!has(errorsWith({ summary: cues }), 'steps'), 'the summary is not blamed on the steps');
  assert.ok(has(errorsWith({ setup: ['Press without flaring', 'Sit on the bench.'] }), 'setup[0]', 'no-template-cues'));
  assert.deepEqual(errorsWith({}), []);
});

test('no-template-cues: a text with no sentence is not a copy, and a text that uses 90 percent of the cue words is', () => {
  assert.ok(!has(errorsWith({ summary: '...' }), 'summary', 'no-template-cues'));
  // Nine of ten words come from the cues ("press" and "flaring" among them): a near copy.
  assert.ok(
    has(errorsWith({ steps: ['Press the bench at about 30 degrees, elbows roughly 45 degrees from the torso.', 'Lower the weights slowly.', 'Press up again.'] }), 'steps[0]', 'no-template-cues'),
  );
  assert.ok(!has(errorsWith({ steps: ['Keep the weights over your chest and your wrists straight.', 'Lower the weights slowly.', 'Press up again.'] }), 'steps[0]', 'no-template-cues'));
});

test('safety: no medical claims', () => {
  for (const text of ['Stop if it hurts. This will treat shoulder pain.', 'Stop first. Good rehab for knees.', 'Stop if sharp pain. We diagnose nothing.', 'Stop at pain; a cure for weak chests.']) {
    assert.ok(has(errorsWith({ safety: text }), 'safety', 'medical advice'), text);
  }
  assert.ok(has(errorsWith({ summary: 'A press that heals the shoulder over time.' }), 'summary', 'medical advice'));
});

test('safety-stop: an exercise with contra tags says to stop, as an instruction', () => {
  const run = (safety: string) => errorsWith({ safety }, { contra: ['shoulder-extension-loaded'] });
  assert.ok(has(run('Keep the weight light on the shoulder.'), 'safety', 'safety-stop'));
  for (const bad of ['Do not stop breathing, and keep the shoulder easy.', 'This is a non-stop shoulder drill.', 'A stopwatch helps your shoulder.']) {
    assert.ok(has(run(bad), 'safety', 'safety-stop'), bad);
  }
  for (const good of ['Stop if you feel sharp pain in the shoulder.', 'Keep it light, and stop when the shoulder hurts.', 'Stop at any sharp shoulder pain.', 'Stop. Your shoulder comes first.']) {
    assert.deepEqual(run(good), [], good);
  }
  assert.deepEqual(errorsWith({ safety: 'Keep the weight light.' }), [], 'no contra tag, no stop line needed');
});

test('safety-area: the safety line names the body area of each contra tag', () => {
  for (const tag of vocab.CONTRA) assert.ok(SAFETY_AREAS[tag], `${tag} needs a body area`);
  const run = (safety: string, contra: string[]) => errorsWith({ safety }, { contra });
  assert.ok(has(run('Stop if you feel sharp pain in the shoulder.', ['elbow-load']), 'safety', 'safety-area'));
  assert.ok(has(run('Stop if you feel sharp pain in the shoulder or elbow.', ['elbow-load', 'wrist-load']), 'safety', 'wrist-load'));
  assert.deepEqual(run('Stop if you feel sharp pain in the shoulder, elbow or wrist.', ['shoulder-extension-loaded', 'elbow-load', 'wrist-load']), []);
  assert.deepEqual(run('Stop if you feel sharp pain in the lower back.', ['lumbar-load']), []);
  assert.deepEqual(run('Stop if you feel sharp knee pain.', ['deep-knee-flexion']), []);
  assert.ok(has(run('Stop if you feel sharp pain in the knee.', ['overhead']), 'safety', 'overhead'));
});

test('pt-BR: safety-stop and safety-area read Portuguese, for the translation and the owner entries alike; no-template-cues is English only', () => {
  for (const tag of vocab.CONTRA) assert.ok(SAFETY_RULES['pt-BR'].areas[tag], `${tag} needs a Portuguese body area`);
  const run = (safety: string, contra: string[]) =>
    validateBank([entry({ guidance: { ...guidance(), safety }, contra }), freePushUp()], KEYS, { language: 'pt-BR' }).filter((e) => e.includes('guidance.safety'));
  assert.deepEqual(run('Pare se sentir dor aguda no ombro.', ['shoulder-extension-loaded']), []);
  assert.deepEqual(run('Interrompa ao sentir dor no cotovelo ou no punho.', ['elbow-load', 'wrist-load']), []);
  assert.deepEqual(run('Pare se a lombar doer.', ['lumbar-load']), []);
  assert.deepEqual(run('Pare se sentir dor nos pés ou nas articulações.', ['impact']), []);
  // An English line in a pt-BR bank says neither: an owner entry left in English is caught.
  assert.ok(run('Stop if you feel sharp pain in the shoulder.', ['shoulder-extension-loaded']).some((e) => e.includes('safety-stop') && e.includes('Pare se')));
  assert.ok(run('Pare se sentir dor no ombro.', ['deep-knee-flexion']).some((e) => e.includes('deep-knee-flexion')));
  for (const good of [
    'Mantenha o ombro estável e pare se sentir dor aguda.',
    'Pare. Seu ombro vem primeiro.',
    'Interrompa imediatamente se o ombro doer.',
    'Mantenha a carga leve e interrompa quando o ombro reclamar.',
    'Pare caso sinta dor no ombro.',
  ])
    assert.deepEqual(run(good, ['overhead']), [], good);
  // "não pare" is the opposite of the instruction; "parar" and "comparecer" hold the letters of "pare" but are not it;
  // a bare "pare" mid-sentence says neither when nor that the set ends.
  for (const bad of [
    'Mantenha o ombro estável e não pare de respirar.',
    'Não pare se o ombro arder um pouco.',
    'Não interrompa quando o ombro cansar.',
    'Mantenha o ombro estável e pare de prender a respiração.',
    'Evite parar de respirar e mantenha o ombro leve.',
    'Comparecer ao treino protege o ombro.',
    'Mantenha o peso leve no ombro.',
  ])
    assert.ok(
      run(bad, ['overhead']).some((e) => e.includes('safety-stop')),
      bad,
    );
});

test('reviewed status needs who and when, and no needs_review line', () => {
  const reviewed = { status: 'reviewed', reviewed_by: 'carlos', reviewed_at: '2026-01-15' };
  assert.deepEqual(errorsWith(reviewed), []);
  assert.ok(has(errorsWith({ status: 'reviewed' }), 'reviewed_by', 'reviewed-accountability'));
  assert.ok(has(errorsWith({ status: 'reviewed', reviewed_by: 'carlos' }), 'reviewed_at', 'reviewed-accountability'));
  assert.ok(has(errorsWith({ ...reviewed, reviewed_by: ' ' }), 'reviewed_by'));
  assert.ok(has(errorsWith({ ...reviewed, reviewed_at: '2026-02-31' }), 'reviewed_at', 'real date'));
  assert.ok(has(errorsWith({ ...reviewed, reviewed_at: day(3) }), 'reviewed_at', 'future'));
  assert.ok(has(errorsWith({ ...reviewed, needs_review: true }), 'status', 'cannot be reviewed while needs_review'));
  assert.ok(has(errorsWith({ reviewed_by: 'carlos' }), 'reviewed_by', 'only for status reviewed'));
});
