// Test support: reads the synthetic Markdown fixtures in this folder (the shape the original deployment kept its
// history in before the database) into blocks, for the seeds and the enrichment tests.

interface LegacyExercise {
  name: string;
  prescription: string;
  rest: string;
  machine?: string;
  cues?: string;
  muscleGroups: string[];
}

interface LegacyDay {
  title: string;
  exercises: LegacyExercise[];
}

interface LegacyBlock {
  number: number;
  fromDate: string;
  toDate: string;
  days: LegacyDay[];
}

/**
 * The blocks of a fixture, in file order. A `## Workout N` line starts a block, `From:`/`To:` give its dates, `### `
 * starts a day, ` - Name: prescription` an exercise, and indented `rest:`, `machine:`, `cues:` and `muscle_groups:`
 * lines fill it in. Anything else is ignored.
 */
export function parseLegacyBlocks(markdown: string): LegacyBlock[] {
  const blocks: LegacyBlock[] = [];
  let block: LegacyBlock | null = null;
  let day: LegacyDay | null = null;
  let exercise: LegacyExercise | null = null;

  for (const raw of markdown.split('\n')) {
    const line = raw.trimEnd();
    const trimmed = line.trim();
    const heading = /^## Workout (\d+)\b/.exec(line);
    if (heading) {
      block = { number: Number(heading[1]), fromDate: '', toDate: '', days: [] };
      blocks.push(block);
      day = null;
      exercise = null;
    } else if (!block) {
      // Text before the first "## Workout N" heading belongs to no block: skip it.
    } else if (line.startsWith('From:')) {
      block.fromDate = line.slice(5).trim();
    } else if (line.startsWith('To:')) {
      block.toDate = line.slice(3).trim();
    } else if (line.startsWith('### ')) {
      day = { title: line.slice(4).trim(), exercises: [] };
      block.days.push(day);
      exercise = null;
    } else if (line.startsWith(' - ') && day) {
      const rest = line.slice(3);
      const colon = rest.indexOf(':');
      exercise = {
        name: (colon === -1 ? rest : rest.slice(0, colon)).trim(),
        prescription: colon === -1 ? '' : rest.slice(colon + 1).trim(),
        rest: '',
        muscleGroups: [],
      };
      day.exercises.push(exercise);
    } else if (exercise && trimmed.startsWith('rest:')) {
      exercise.rest = trimmed.slice(5).trim();
    } else if (exercise && trimmed.startsWith('machine:')) {
      exercise.machine = trimmed.slice(8).trim();
    } else if (exercise && trimmed.startsWith('cues:')) {
      exercise.cues = trimmed.slice(5).trim();
    } else if (exercise && trimmed.startsWith('muscle_groups:')) {
      exercise.muscleGroups = trimmed
        .slice(14)
        .trim()
        .replace(/^\[|\]$/g, '')
        .split(',')
        .map((t) => t.trim())
        .filter(Boolean);
    }
  }
  return blocks;
}
