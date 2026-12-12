#!/usr/bin/env node
/**
 * Takes the template's later changes into this repository. A preview by default, like the other operator tools.
 *
 *   npm run upgrade                             # fetch the template and say what merging its latest release would bring; changes nothing
 *   npm run upgrade -- --to v1.2.0              # the same for one release tag (`--to main` follows the unreleased branch)
 *   npm run upgrade -- --apply                  # merge the target (a merge commit, never a rebase or a force) and record its version
 *   npm run upgrade -- --apply --ack-required   # the same when a release in between lists a "Required action"
 *   npm run upgrade -- --bridge                 # once, when this repository shares no history with the template (add --yes to do it)
 *
 * The target is the newest `vX.Y.Z` tag on the template's `main`, else `main` itself when the template has no tag.
 * It prints the CHANGELOG.md sections between the version you are on and the target, and `--apply` stops before
 * merging when one of them has a "Required action" line, until you pass `--ack-required`. It also lists the variables
 * those releases renamed, newly require or no longer read, from the target's `scripts/upgrade-notes.json`: advice
 * only, never a second stop. After a merge it records
 * the merged version in `instance/template-version` (VERSION_FILE), which the template ignores and you track, so it
 * never conflicts. It refuses a tag older than that version, an unknown tag, a dirty working tree and a missing
 * `upstream` remote (`npm run upstream:link`).
 *
 * A repository made with GitHub's "Use this template", or from a history-free export of the template, has no
 * common ancestor with it, and a plain merge would conflict on every file. `--bridge` records the template's `main` (what
 * "Use this template" copies; `--to <tag>` when you created the repository from that release) as already merged and keeps every file of yours as it is (`git merge -s ours`), so that later merges only bring what the
 * template changed afterwards. Run it right after you create the repository, or after you have brought your tree
 * level with the template by hand: whatever the template has and you lack at that moment is not merged later.
 */
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { BASELINE, REPLACED_BY_BASELINE } from '../db/baseline.ts';
import { guidanceInInstance } from '../db/gen-guidance-migration.ts';
import { CATALOG_SYNCS, type CatalogSync, INSTANCE_DIR, instanceMode, lastMatching, nameProblems, SQL_FILE } from '../db/migration-files.ts';
import { INSTANCE_ROOT, mergeOverlay, overlayExists } from '../lib/catalog/load.ts';
import { describeNote, NOTES_FILE, parseUpgradeNotesText, type UpgradeNote } from './upgrade-notes.ts';
import { UPSTREAM_REMOTE } from './upstream.ts';

/** The template version this deployment last merged: one line, a tag (`v1.2.0`) or `git describe` of a merged commit (`v1.2.0-4-gabc1234`). */
const VERSION_FILE = 'instance/template-version';

const MAIN = `${UPSTREAM_REMOTE}/main`;
/**
 * The template's tags are fetched into their own namespace (`refs/upstream-tags/v1.2.0`, written `upstream-tags/v1.2.0`),
 * never into your `refs/tags/`: a tag of your own with a release's name can neither block the fetch nor pass for a release.
 */
const TAGS = 'upstream-tags/';
/** The git revision of a target: `upstream/main`, or a release tag in the template's namespace. */
const refOf = (target: string): string => (target === MAIN ? MAIN : `${TAGS}${target}`);

export interface UpgradeState {
  dirty: boolean;
  branch: string | null;
  hasUpstream: boolean;
  /** What is merged: a release tag, or `upstream/main`. */
  target: string;
  /** Why the requested target is refused (unknown, older than the version you are on), or null. */
  targetError: string | null;
  /** The version this branch is on: VERSION_FILE, else the newest template tag in its history; null when neither exists. */
  from: string | null;
  /** The CHANGELOG.md sections of the target that are newer than `from`; null when the target has no CHANGELOG.md. */
  sections: ChangelogSection[] | null;
  /** The target's upgrade notes (NOTES_FILE) newer than `from`, or why they could not be read; none when the target has no such file. */
  notes: UpgradeNote[] | { error: string };
  /** The "Required action" lines of the CHANGELOG.md at the merge base: an "Unreleased" one already there was merged before and does not stop the merge again. */
  seenRequired: string[];
  /** False when this branch and the target have no common ancestor. */
  related: boolean;
  /** Commits of the target that this branch does not have. */
  behind: number;
  /** Migration files the merge would add. */
  newMigrations: string[];
  /** What the deployment's overlays would break against the target's `data/` lists (`overlayProblems`), each with its fix. */
  overlayProblems: string[];
  /** Files in `db/migrations/` that the merge would change or remove but this repository already has (an applied migration must never change). */
  changedMigrations: string[];
  /** What the runner would refuse in `db/migrations/` after the merge, each with its fix (`postMergeMigrationProblems`). */
  migrationProblems: string[];
  /** When the template ships the schema baseline and this branch does not: the files it replaced that this branch lacks (taking the template would leave no way to apply them). */
  missingReplacedMigrations: string[];
  /** Of those, the ones the common ancestor had: deleted on this branch, so merging v0.3.0 does not bring them back. */
  missingDeletedHere: string[];
  /** Every file the merge would change. */
  changedFiles: string[];
  /** Files outside the customization surface that both this branch and the template changed since they diverged: the likely conflicts. */
  divergedFiles: string[];
}

/**
 * The files a deployment is meant to own and the template does not track, so they never conflict. This list is the
 * owner; the "Yours" table of docs/customization-surface.md names the same paths (update-path.test.ts fails when
 * they differ). The other files of `instance/` (README, example, schema) are the template's.
 */
export const SURFACE = [
  /^instance\/spotter\.config\.json$/,
  /^instance\/logo\.svg$/,
  /^instance\/icons\//,
  /^instance\/template-version$/,
  /^instance\/migrations\//,
  /^instance\/rls-expected\.json$/,
  /^instance\/exercises\.json$/,
  /^instance\/equipment\.json$/,
  /^docs\/drafts\//,
  /^\.env\.local$/,
  /^\.env\.production$/,
];

/** The files both sides changed, minus the surface: what a merge will have to reconcile. */
export function divergedOutsideSurface(ours: string[], theirs: string[]): string[] {
  const theirSet = new Set(theirs);
  return ours.filter((file) => theirSet.has(file) && !SURFACE.some((pattern) => pattern.test(file)));
}

/** The generated syncs: a deployment's copy is deleted and regenerated after the merge, never moved. */
const GENERATED: [RegExp, string][] = (['guidance', 'equipment'] as const).map((kind) => [CATALOG_SYNCS[kind].file, CATALOG_SYNCS[kind].command]);

/** How a deployment keeps a catalog: a sync of its own in `instance/migrations/`, an overlay with no sync yet, or neither. */
export type CatalogMode = 'own-sync' | 'overlay' | null;

/** The mode of each catalog in this checkout. */
const catalogModes = (): Record<CatalogSync, CatalogMode> => {
  const inInstance = (kind: CatalogSync): boolean => (kind === 'guidance' ? guidanceInInstance() : instanceMode(kind));
  const mode = (kind: CatalogSync): CatalogMode => (lastMatching(INSTANCE_DIR, CATALOG_SYNCS[kind].file) !== null ? 'own-sync' : inInstance(kind) ? 'overlay' : null);
  return { equipment: mode('equipment'), guidance: mode('guidance') };
};

/**
 * The reminder when the merge brings a template sync of a catalog this deployment overlays. With a sync of its own the
 * template's runs after it on its database, so a new one is due before the deploy (`npm run migrate` refuses until
 * then). With an overlay and no sync yet, one is due only if the overlay changes that table. Null when none applies.
 */
export function catalogReminder(incoming: readonly string[], modes: Readonly<Record<CatalogSync, CatalogMode>>): string | null {
  const brought = (['equipment', 'guidance'] as const).filter((kind) => modes[kind] !== null && incoming.some((file) => CATALOG_SYNCS[kind].file.test(file)));
  if (brought.length === 0) return null;
  const run = (kinds: readonly CatalogSync[]): string => kinds.map((kind) => CATALOG_SYNCS[kind].command).join(' and ');
  const due = brought.filter((kind) => modes[kind] === 'own-sync');
  const maybe = brought.filter((kind) => modes[kind] === 'overlay');
  const parts = [
    ...(due.length > 0
      ? [
          `the template brings a ${due.join(' and ')} sync that runs after yours on your database: after the merge run ${run(due)} and commit what it writes in instance/migrations/, then deploy (npm run migrate refuses until then)`,
        ]
      : []),
    ...(maybe.length > 0
      ? [
          `the template brings a ${maybe.join(' and ')} sync and you overlay that list: after the merge run ${run(maybe)} and commit any file it writes (it writes one only when your overlay changes the table)`,
        ]
      : []),
  ];
  return `${parts.join('; ')}; docs/runbooks/migrations.md, "Your own migrations"`;
}

/** The fix for one overlay problem the target's lists would cause. */
const overlayFix = (problem: string): string =>
  / is a template entry/.test(problem)
    ? 'the template now ships this id or key: give your entry another one, or, if it is the same exercise or item, move your fields under "override" (history logged under an id stays with that id)'
    : /no template entry has this/.test(problem)
      ? 'the template removed or renamed it: drop that override, or keep the entry under "add" with an id or key of your own'
      : 'fix the overlay (instance/README.md, "Your own exercises and equipment")';

/**
 * What a deployment's overlay (`overlay`, parsed; undefined when it has none) would break against the template's list at
 * the target (`templateText`, the file there; null when the target has none): each problem of the loader's merge with
 * its fix. After such a merge the build, `npm run migrate`, doctor and the coach would all stop on it.
 */
export function overlayProblems(name: 'exercises.json' | 'equipment.json', templateText: string | null, overlay: unknown): string[] {
  if (templateText === null || overlay === undefined) return [];
  let template: unknown;
  try {
    template = JSON.parse(templateText);
  } catch (error) {
    return [`data/${name} at the target does not parse (${(error as Error).message}): check the release before merging`];
  }
  if (!Array.isArray(template)) return [];
  try {
    mergeOverlay(name, template, overlay);
    return [];
  } catch (error) {
    return (error as Error).message.split('\n').map((problem) => `${problem}, against data/${name} of the target: ${overlayFix(problem)}`);
  }
}

/**
 * How to take a file of this branch out of the template's way. A generated file that has the template's name (`sameName`)
 * is recorded under it wherever it ran, so the template's file would be skipped there until that row goes.
 */
function fixFor(file: string, sameName = false): string {
  const generated = GENERATED.find(([pattern]) => pattern.test(file));
  if (!generated) return `move db/migrations/${file} to instance/migrations/`;
  const forget = sameName ? `, then on every database that applied it run \`delete from _migrations where name = '${file}'\` before the deploy (so the template's file runs)` : '';
  return `delete db/migrations/${file}, merge${forget}, then run ${generated[1]}`;
}

/**
 * The runner's own file checks (db/migration-files.ts) over `db/migrations/` as the merge would leave it: this branch's
 * files (`mine`) plus the ones the template adds (`incoming`). A file of the template's (`template`, its whole folder)
 * that this branch has with other content (`differing`) clashes too. Each problem names the fix for the files of yours.
 */
export function postMergeMigrationProblems({
  mine,
  incoming,
  template,
  differing,
}: {
  mine: readonly string[];
  incoming: readonly string[];
  template: ReadonlySet<string>;
  differing: readonly string[];
}): string[] {
  const yours = (file: string): boolean => !template.has(file) || differing.includes(file);
  const fixes = (files: readonly string[]): string => {
    const own = files.filter(yours);
    return own.length > 0 ? `: ${own.map((f) => fixFor(f, differing.includes(f))).join('; ')}` : '';
  };
  const { unnamed, duplicates } = nameProblems([...mine, ...incoming].filter((f) => SQL_FILE.test(f)));
  return [
    ...unnamed.map((file) => `${file} is not named NNN_description.sql${fixes([file])}`),
    ...duplicates.map((same) => `${same.length} files numbered ${same[0]?.slice(0, 3)} (${same.join(', ')})${fixes(same)}`),
    ...differing.map((file) => `your ${file} differs from the template's file of that name${fixes([file])}`),
  ];
}

// ---- Versions and the changelog ----

type Version = readonly [number, number, number];

/** The `vX.Y.Z` a tag, a `git describe` output or a CHANGELOG heading starts with, or null. */
function parseVersion(text: string): Version | null {
  const m = /^v(\d+)\.(\d+)\.(\d+)(?![\d.])/.exec(text);
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null;
}

const compare = (a: Version, b: Version): number => a[0] - b[0] || a[1] - b[1] || a[2] - b[2];

const ZERO: Version = [0, 0, 0];

/** A release tag is exactly `vX.Y.Z` (docs/runbooks/releases.md). */
const isReleaseTag = (name: string): boolean => /^v\d+\.\d+\.\d+$/.test(name);

/** The newest release tag of a list, or null. */
function latestTag(tags: string[]): string | null {
  const releases = tags.filter(isReleaseTag);
  releases.sort((a, b) => compare(parseVersion(b) ?? ZERO, parseVersion(a) ?? ZERO));
  return releases[0] ?? null;
}

/** Why `--to <tag>` is refused as unknown (not a release tag on the template's main), or null. */
function unknownTag(tag: string, releaseTags: string[]): string | null {
  if (isReleaseTag(tag) && releaseTags.includes(tag)) return null;
  return `unknown tag ${tag}: the template's release tags are ${releaseTags.length > 0 ? releaseTags.join(', ') : 'none'} (or use --to main)`;
}

/** Why a release tag is refused as older than the version this branch is on, or null. */
function olderThanCurrent(tag: string, from: string | null): string | null {
  const current = from === null ? null : parseVersion(from);
  if (current === null) return null;
  const order = compare(parseVersion(tag) ?? ZERO, current);
  // A `from` past the tag (v1.2.0-3-gabc1234, a merge of main) is newer than the tag itself.
  if (order < 0 || (order === 0 && from !== tag)) return `${tag} is older than the version you are on (${from}): an upgrade never goes back`;
  return null;
}

export interface ChangelogSection {
  heading: string;
  /** Null for "Unreleased". */
  version: Version | null;
  body: string;
}

/** The `## ` sections of CHANGELOG.md that are a release (`## vX.Y.Z ...`) or `## Unreleased`; others are skipped. */
export function changelogSections(text: string): ChangelogSection[] {
  const sections: ChangelogSection[] = [];
  for (const chunk of text.split(/^## /m).slice(1)) {
    const newline = chunk.indexOf('\n');
    const heading = (newline === -1 ? chunk : chunk.slice(0, newline)).trim();
    const body = newline === -1 ? '' : chunk.slice(newline + 1).trim();
    if (/^Unreleased\b/i.test(heading)) sections.push({ heading, version: null, body });
    else {
      const version = parseVersion(heading);
      if (version) sections.push({ heading, version, body });
    }
  }
  return sections;
}

/** True for a release after `from` up to `to`; `to` null means the template's `main`, which adds "Unreleased" (a null version). `from` null keeps every earlier release. */
function inRange(from: string | null, to: string | null): (version: Version | null) => boolean {
  const after = from === null ? null : parseVersion(from);
  const upTo = to === null ? null : parseVersion(to);
  return (version) => {
    if (version === null) return upTo === null;
    return (after === null || compare(version, after) > 0) && (upTo === null || compare(version, upTo) <= 0);
  };
}

/** The sections after `from` up to `to` (`inRange`). */
const sectionsBetween = (sections: ChangelogSection[], from: string | null, to: string | null): ChangelogSection[] => sections.filter(({ version }) => inRange(from, to)(version));

/** The upgrade notes after `from` up to `to` (`inRange`), from the text of the target's notes file; none when it has no such file. */
function notesBetween(text: string | null, from: string | null, to: string | null): UpgradeState['notes'] {
  if (text === null) return [];
  try {
    const wanted = inRange(from, to);
    return parseUpgradeNotesText(text).filter((note) => wanted(note.version === 'Unreleased' ? null : parseVersion(note.version)));
  } catch (error) {
    return { error: (error as Error).message };
  }
}

/**
 * The marker release authors write (docs/runbooks/releases.md): a top-level CHANGELOG bullet (`-` or `*`) whose text
 * starts with "Required action(s)", bold or not, with or without a qualifier before the colon
 * (`- **Required action, before you merge:** ...`).
 */
const REQUIRED_ACTION = /^[-*] (?:\*\*|__)?Required actions?\b/;

/** The "Required action" lines of a CHANGELOG.md. */
const requiredLines = (text: string): string[] => text.split('\n').filter((line) => REQUIRED_ACTION.test(line));

/**
 * The "Required action" bullets of the given sections, each prefixed with its release (`v1.2.0`, `Unreleased`). One in
 * `seen` (the "Unreleased" actions of the CHANGELOG at the merge base: merged before through `--to main`) is left out,
 * in any section, so it does not stop the merge again once that section is released.
 */
function requiredActions(sections: ChangelogSection[], seen: string[]): string[] {
  return sections.flatMap(({ heading, body }) =>
    requiredLines(body)
      .filter((line) => !seen.includes(line))
      .map((line) => `${heading.split(/[ :(]/)[0]}: ${line.slice(2)}`),
  );
}

// ---- What the merge runs, where, with which secret ----

/** Instructions a coding agent follows, with your shell and env files, in any folder: never docs. Checked first. */
const AGENT = [/(^|\/)(AGENTS|CLAUDE|GEMINI)(\.override)?\.md$/, /^\.github\/.*instructions[^/]*\.md$/, /^\.github\/instructions\//, /^\.cursor\//, /^\.claude\//];

/** Files nothing runs or feeds to a model or an agent: the docs. */
const NOT_RUN = [/^docs\//, /^[^/]+\.md$/, /^\.github\/[^/]+\.md$/, /^instance\/README\.md$/, /^LICENSE$/, /^\.env\.example$/];

/**
 * Where the template's code runs with something secret. Every group can read a secret or a person's data: there is no
 * safe subset of a merge, only an order in which to read it. The first matching group names a file; a file no group
 * names is "unclassified", never assumed safe.
 */
const EXPOSURE: { runs: string; patterns: RegExp[]; cap?: number }[] = [
  { runs: 'your coding agent, with your shell and env files: the instructions it follows', patterns: AGENT },
  {
    runs: 'what git tracks and how: .gitignore keeps your env files and instance files out of commits, .gitattributes sets line endings',
    patterns: [/^\.gitignore$/, /^\.gitattributes$/],
  },
  {
    runs: 'npm ci and npm run (dependency install scripts, the prepare hook, the package scripts and the tool configs they load) on your machine with your shell and env files, in GitHub Actions and in the Netlify build',
    patterns: [
      /^(frontend\/)?package(-lock)?\.json$/,
      /^\.husky\//,
      /^\.npmrc$/,
      /^\.nvmrc$/,
      /^tsconfig[^/]*\.json$/,
      /^biome\.jsonc?$/,
      /^knip\.jsonc?$/,
      /^playwright\.config\.ts$/,
      /^e2e\//,
      /^instance\/rls-expected\.json$/,
    ],
  },
  {
    runs: 'GitHub Actions: what runs in your CI and which repository secrets it gets (COACH_API_KEY, DATABASE_URL, DATABASE_URL_DIRECT, BACKUP_DATABASE_URL, DATABASE_CA)',
    patterns: [/^\.github\//],
  },
  // Before the build group: instance/migrations/ is SQL for the database, not config the build reads.
  { runs: 'migrations, run as the database owner by your next production build: every row can be read or changed', patterns: [/^db\/migrations\//, /^instance\/migrations\//] },
  {
    runs: 'the Netlify production build, beside DATABASE_URL_DIRECT (the database owner) and the VITE_* variables',
    patterns: [/^netlify\.toml$/, /^frontend\/[^/]+$/, /^scripts\/icons\.ts$/, /^instance\//],
  },
  {
    runs: 'the coach and the command-line tools: COACH_API_KEY and DATABASE_URL (the database owner) in GitHub Actions, your env files on your machine, DATABASE_URL_DIRECT for db/ in the Netlify build',
    patterns: [/^coach\//, /^lib\//, /^db\//, /^scripts\//, /^data\//],
  },
  // The app is most of a release and the browser holds no secret of yours: the only list cut short.
  { runs: "the app, in your people's browsers, with their session and training data", patterns: [/^frontend\/src\//], cap: 12 },
];

interface ExposureGroup {
  runs: string;
  files: string[];
  cap: number | undefined;
}

/** A group's files, all of them unless the group has a cap. */
const listed = ({ runs, files, cap }: ExposureGroup): string =>
  cap === undefined || files.length <= cap ? `${runs}: ${files.join(', ')}` : `${runs} (first ${cap} of ${files.length}): ${files.slice(0, cap).join(', ')}`;

/** The changed files by where they run with a secret, the docs apart, and the files no rule places (`unclassified`). */
export function exposureOf(files: string[]): { groups: ExposureGroup[]; docs: string[]; unclassified: string[] } {
  const groups = EXPOSURE.map(({ runs, cap }) => ({ runs, cap, files: [] as string[] }));
  const docs: string[] = [];
  const unclassified: string[] = [];
  for (const file of files) {
    if (!AGENT.some((pattern) => pattern.test(file)) && NOT_RUN.some((pattern) => pattern.test(file))) {
      docs.push(file);
      continue;
    }
    const index = EXPOSURE.findIndex(({ patterns }) => patterns.some((pattern) => pattern.test(file)));
    if (index === -1) unclassified.push(file);
    else groups[index]?.files.push(file);
  }
  return { groups: groups.filter((group) => group.files.length > 0), docs, unclassified };
}

export interface UpgradePlan {
  blockers: string[];
  lines: string[];
  /** The "Required action" lines between the version you are on and the target: `--apply` needs `--ack-required`. */
  required: string[];
}

/** What to tell the operator, from the facts git gave. Pure, so a test can run it. */
export function planUpgrade(state: UpgradeState): UpgradePlan {
  const blockers: string[] = [];
  if (!state.hasUpstream) blockers.push(`no "${UPSTREAM_REMOTE}" remote: run npm run upstream:link`);
  if (state.branch === null) blockers.push('detached HEAD: check out the branch you deploy from');
  if (state.dirty) blockers.push('uncommitted changes: commit or stash them first');
  if (state.targetError) blockers.push(state.targetError);
  const lines: string[] = [];
  const required: string[] = [];
  if (blockers.length > 0) return { blockers, lines, required };
  const missing = state.missingReplacedMigrations;
  if (missing.length > 0) {
    const restore = `git checkout ${TAGS}v0.3.0 -- ${missing.map((name) => `db/migrations/${name}`).join(' ')}`;
    const how = !state.related
      ? `this repository shares no history with the template, so take them from the tag v0.3.0 by hand (${restore}), commit, deploy`
      : state.missingDeletedHere.length > 0
        ? `merging v0.3.0 will not restore ${state.missingDeletedHere.join(', ')} (deleted on this branch): restore by hand (${restore}), commit, deploy`
        : 'merge the template tag v0.3.0 first (npm run upgrade -- --to v0.3.0 --apply) and deploy it, so its build applies them';
    blockers.push(
      `the template replaced migrations 001 to 018 with one baseline file, and this branch lacks ${missing.join(', ')}: ${how}, then run this again (docs/runbooks/migrations.md, "The schema baseline")`,
    );
    return { blockers, lines, required };
  }
  if (state.migrationProblems.length > 0) {
    blockers.push(...state.migrationProblems.map((p) => `after the merge every build would refuse db/migrations/: ${p} (docs/runbooks/migrations.md, "Your own migrations")`));
    return { blockers, lines, required };
  }
  if (state.overlayProblems.length > 0) {
    blockers.push(...state.overlayProblems.map((p) => `after the merge the build, npm run migrate and the coach would refuse your overlay: ${p}. Fix it, commit, then run this again`));
    return { blockers, lines, required };
  }
  if (!state.related) {
    lines.push('this repository shares no history with the template (made with "Use this template", or from a history-free export).');
    lines.push(
      `a plain merge would conflict on every file. First time: npm run upgrade -- --bridge (it records the template's main as merged, or with --to <tag> the release you created this repository from; it lists what it would skip and asks for --yes; read the header of scripts/upgrade.ts).`,
    );
    lines.push('already bridged before? Then the template rewrote its history. Do NOT bridge again: that would skip every change in the rewrite. Read `git log upstream/main` and merge by hand.');
    return { blockers, lines, required };
  }
  if (state.behind === 0) {
    lines.push(`already up to date with ${state.target}`);
    return { blockers, lines, required };
  }
  lines.push(`${state.behind} new commit${state.behind === 1 ? '' : 's'} from the template, up to ${state.target} (you are on ${state.from ?? 'an unrecorded version'})`);
  if (state.sections === null) lines.push(`the template has no CHANGELOG.md at ${state.target}: read its release notes before merging`);
  else if (state.sections.length > 0) {
    lines.push(`changelog, ${state.from ?? 'every release'} to ${state.target}:`);
    for (const section of state.sections) lines.push('', `## ${section.heading}`, '', section.body);
    lines.push('');
    required.push(...requiredActions(state.sections, state.seenRequired));
  }
  // Advice beside the changelog, never a second gate: the "Required action" lines stay the only stop.
  if ('error' in state.notes) {
    lines.push(`warning: the template's ${NOTES_FILE} at ${state.target} could not be read (${state.notes.error}): read the changelog for renamed variables`);
  } else if (state.notes.length > 0) {
    lines.push(`variables, ${state.from ?? 'every release'} to ${state.target} (after the merge, npm run doctor warns about a renamed name still set under its old one):`);
    for (const note of state.notes) for (const line of describeNote(note)) lines.push(` - ${note.version}: ${line}`);
  }
  if (state.newMigrations.length > 0) {
    lines.push(
      `${state.newMigrations.length} new migration${state.newMigrations.length === 1 ? '' : 's'} (applied by your next production build, before the frontend deploys): ${state.newMigrations.join(', ')}`,
    );
  }
  if (state.changedMigrations.length > 0) {
    lines.push(`warning: the template changed migrations you already have: ${state.changedMigrations.join(', ')}. An applied migration is never edited, so read the diff before merging.`);
  }
  const { groups, docs, unclassified } = exposureOf(state.changedFiles);
  if (groups.length > 0 || unclassified.length > 0) {
    lines.push(
      `before merging, read the code this merge makes you run. It is not a short list: each file below runs with a secret or with your people's data, so link only a template you trust (git diff HEAD...${refOf(state.target)} -- <file>):`,
    );
    for (const group of groups) lines.push(` - ${listed(group)}`);
    if (unclassified.length > 0) lines.push(` - unclassified, no rule says where these run, so read each: ${unclassified.join(', ')}`);
  }
  if (docs.length > 0) lines.push(` - not run (docs): ${docs.length} file${docs.length === 1 ? '' : 's'}`);
  if (state.divergedFiles.length > 0) {
    lines.push(
      `warning: you and the template both changed ${state.divergedFiles.length} file${state.divergedFiles.length === 1 ? '' : 's'} outside the customization surface (docs/customization-surface.md); expect conflicts: ${state.divergedFiles.join(', ')}`,
    );
  }
  if (required.length > 0) {
    lines.push(`required action${required.length === 1 ? '' : 's'} in these releases (do or plan each before the merge reaches production):`);
    for (const action of required) lines.push(` - ${action}`);
  }
  return { blockers, lines, required };
}

// ---- git ----

function git(args: string[]): string {
  return execFileSync('git', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
}

const lines = (text: string): string[] => text.split('\n').filter((l) => l !== '');

/** Prints a diagnostic and exits 1; used for every git failure that is not a normal answer. */
function fail(message: string, fix?: string): never {
  console.error(`error: ${message}`);
  if (fix) console.error(`fix: ${fix}`);
  process.exit(1);
}

const stderrOf = (error: unknown): string => (error as { stderr?: string }).stderr?.trim() || (error as Error).message;

/** Git's answer, or null when the command exits non-zero (no such ref, no tag to describe, no such file). */
function gitOrNull(args: string[]): string | null {
  try {
    return git(args);
  } catch (error) {
    if (typeof (error as { status?: unknown }).status === 'number') return null;
    return fail(`git could not run: ${stderrOf(error)}`);
  }
}

/** True when HEAD and the target share an ancestor. `git merge-base` exits 1 for "none"; any other failure is an error, never "unrelated". */
function isRelated(target: string): boolean {
  try {
    git(['merge-base', 'HEAD', target]);
    return true;
  } catch (error) {
    if ((error as { status?: number }).status === 1) return false;
    return fail(`git merge-base failed: ${stderrOf(error)}`);
  }
}

/** The migration file names in `db/migrations/` at a revision. */
const migrationsAt = (rev: string): Set<string> => new Set(lines(git(['ls-tree', '--name-only', rev, 'db/migrations/'])).map((f) => f.replace('db/migrations/', '')));

/** The template's release tags (`vX.Y.Z` in its namespace) in the history of `rev`. */
const releaseTagsIn = (rev: string): string[] => lines(git(['for-each-ref', '--merged', rev, '--format=%(refname:strip=2)', `refs/${TAGS}`])).filter(isReleaseTag);

/**
 * The version recorded in VERSION_FILE as committed (HEAD, never the working tree: a file left by an aborted merge is not
 * a merge), else the newest template release in this branch's history, else null.
 */
function currentVersion(releaseTags: string[]): string | null {
  const recorded = gitOrNull(['show', `HEAD:${VERSION_FILE}`])?.trim() ?? null;
  if (recorded !== null) {
    if (parseVersion(recorded)) return recorded;
    console.error(`warning: ${VERSION_FILE} holds "${recorded}", which is not a version: ignored`);
  }
  return latestTag(releaseTagsIn('HEAD').filter((tag) => releaseTags.includes(tag)));
}

/** The version a merged target is: its tag, or for main the latest release plus the commits after it (`v1.2.0-4-gabc1234`); null when main has no release. */
function versionOf(target: string, releaseTags: string[]): string | null {
  if (target !== MAIN) return target;
  const latest = latestTag(releaseTags);
  if (latest === null) return null;
  const after = Number(git(['rev-list', '--count', `${refOf(latest)}..${MAIN}`]));
  return after === 0 ? latest : `${latest}-${after}-g${git(['rev-parse', '--short', MAIN])}`;
}

function gather(to: string | null, bridge: boolean): { state: UpgradeState; releaseTags: string[] } {
  let hasUpstream: boolean;
  let branchName: string;
  let dirty: boolean;
  try {
    hasUpstream = lines(git(['remote'])).includes(UPSTREAM_REMOTE);
    branchName = git(['rev-parse', '--abbrev-ref', 'HEAD']);
    dirty = git(['status', '--porcelain']) !== '';
  } catch (error) {
    return fail(`not a usable git checkout: ${stderrOf(error)}`);
  }
  const state: UpgradeState = {
    dirty,
    branch: branchName === 'HEAD' ? null : branchName,
    hasUpstream,
    target: MAIN,
    targetError: null,
    from: null,
    sections: [],
    notes: [],
    seenRequired: [],
    related: true,
    behind: 0,
    newMigrations: [],
    overlayProblems: [],
    changedMigrations: [],
    migrationProblems: [],
    missingReplacedMigrations: [],
    missingDeletedHere: [],
    changedFiles: [],
    divergedFiles: [],
  };
  if (!hasUpstream || dirty || state.branch === null) return { state, releaseTags: [] };
  if (git(['rev-parse', '--is-shallow-repository']) === 'true') fail('this is a shallow clone, so the shared history cannot be checked', 'git fetch --unshallow, then run this again');
  try {
    // No `+` on the tags: git then refuses a release tag the template moved (except to a later commit of its own history),
    // so what you previewed and merge is what was released.
    // Not --quiet: a rejected tag is named only in the progress output, which stays captured unless the fetch fails.
    git(['fetch', '--prune', '--no-tags', UPSTREAM_REMOTE, `+refs/heads/*:refs/remotes/${UPSTREAM_REMOTE}/*`, `refs/tags/*:refs/${TAGS}*`]);
  } catch (error) {
    const stderr = stderrOf(error);
    fail(
      `git fetch ${UPSTREAM_REMOTE} failed: ${stderr}`,
      /\[rejected\].*upstream-tags\//.test(stderr)
        ? `the template moved a release tag you fetched before: ask its owner why, then drop your copy (git update-ref -d refs/${TAGS}<tag>) and run this again`
        : 'check the network and the remote address: git remote get-url upstream',
    );
  }
  if (gitOrNull(['rev-parse', '--verify', '--quiet', MAIN]) === null) {
    fail(`the template has no "main" branch at ${git(['remote', 'get-url', UPSTREAM_REMOTE])}`, "this tool follows the template's main branch and its tags; link a repository that has one");
  }
  // Only tags on the template's main are its releases.
  const releaseTags = releaseTagsIn(MAIN);
  state.from = currentVersion(releaseTags);
  if (to === null) {
    // A repository made with "Use this template" holds the template's main, not its latest tag: a bridge records main.
    state.target = bridge ? MAIN : (latestTag(releaseTags) ?? MAIN);
    const older = state.target === MAIN ? null : olderThanCurrent(state.target, state.from);
    if (older) state.targetError = `${older}. No newer release yet: wait for one, or follow main with --to main`;
  } else if (to !== 'main') {
    state.target = to;
    state.targetError = unknownTag(to, releaseTags) ?? olderThanCurrent(to, state.from);
  }
  if (state.targetError) return { state, releaseTags };
  const target = refOf(state.target);
  const changelog = gitOrNull(['show', `${target}:CHANGELOG.md`]);
  const upTo = state.target === MAIN ? null : state.target;
  state.sections = changelog === null ? null : sectionsBetween(changelogSections(changelog), state.from, upTo);
  state.notes = notesBetween(gitOrNull(['show', `${target}:${NOTES_FILE}`]), state.from, upTo);
  // The deployment's overlays (working tree) against the target's lists: a clean merge can still leave them refused.
  for (const name of ['exercises.json', 'equipment.json'] as const) {
    if (!overlayExists(name)) continue;
    let overlay: unknown;
    try {
      overlay = JSON.parse(readFileSync(join(INSTANCE_ROOT, name), 'utf8'));
    } catch (error) {
      state.overlayProblems.push(`instance/${name} is not valid JSON (${(error as Error).message})`);
      continue;
    }
    state.overlayProblems.push(...overlayProblems(name, gitOrNull(['show', `${target}:data/${name}`]), overlay));
  }
  // Taking a template that ships the baseline (by merge or by bridge) deletes the files it replaced: this branch must have them all first.
  const mine = migrationsAt('HEAD');
  if (migrationsAt(target).has(BASELINE) && !mine.has(BASELINE)) {
    state.missingReplacedMigrations = REPLACED_BY_BASELINE.filter((name) => !mine.has(name));
  }
  state.related = isRelated(target);
  if (!state.related) return { state, releaseTags };
  state.behind = Number(git(['rev-list', '--count', `HEAD..${target}`]));
  try {
    // quotePath=false keeps non-ASCII names unquoted, so the surface patterns and the two lists compare as written.
    state.changedFiles = lines(git(['-c', 'core.quotePath=false', 'diff', '--name-only', '--no-renames', `HEAD...${target}`]));
    const base = git(['merge-base', 'HEAD', target]);
    const changed = (rev: string): string[] => lines(git(['-c', 'core.quotePath=false', 'diff', '--name-only', '--no-renames', base, rev]));
    state.divergedFiles = divergedOutsideSurface(changed('HEAD'), changed(target));
    const inBase = migrationsAt(base);
    state.missingDeletedHere = state.missingReplacedMigrations.filter((name) => inBase.has(name));
    // Only the base's "Unreleased" actions were merged without their release: the same text under an older release is not.
    const baseUnreleased = changelogSections(gitOrNull(['show', `${base}:CHANGELOG.md`]) ?? '').filter((section) => section.version === null);
    state.seenRequired = baseUnreleased.flatMap((section) => requiredLines(section.body));
  } catch (error) {
    fail(`could not compare your changes with the template's: ${stderrOf(error)}`, 'run git fetch upstream and try again');
  }
  try {
    const removed = new Set<string>();
    for (const change of lines(git(['diff', '--name-status', '--no-renames', `HEAD...${target}`, '--', 'db/migrations']))) {
      const [status, file] = change.split('\t');
      if (!file) continue;
      const name = file.replace('db/migrations/', '');
      if (status === 'A') state.newMigrations.push(name);
      else state.changedMigrations.push(name);
      if (status === 'D') removed.add(name);
    }
    // The folder as the merge leaves it: this branch's files less the ones the template deletes, plus the ones it adds.
    const kept = [...mine].filter((file) => !removed.has(file));
    const blob = (rev: string, file: string): string => git(['rev-parse', `${rev}:db/migrations/${file}`]);
    const differing = state.newMigrations.filter((file) => mine.has(file) && blob('HEAD', file) !== blob(target, file));
    state.migrationProblems = postMergeMigrationProblems({ mine: kept, incoming: state.newMigrations, template: migrationsAt(target), differing });
  } catch (error) {
    fail(`could not compare your migrations with the template's: ${stderrOf(error)}`, 'run git fetch upstream and try again');
  }
  return { state, releaseTags };
}

/** Writes VERSION_FILE and stages it (`-f`: the template's .gitignore lists it, so it is never the template's). */
function stageVersion(version: string | null): void {
  if (version === null) {
    console.log(`${VERSION_FILE} not written: no release tag precedes the merged template commit`);
    return;
  }
  const file = join(git(['rev-parse', '--show-toplevel']), VERSION_FILE);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, `${version}\n`);
  git(['add', '-f', VERSION_FILE]);
}

/** Merges without committing, stages VERSION_FILE, then commits; on a conflict the version file waits, staged, for your merge commit. */
function merge(args: string[], version: string | null): void {
  try {
    // rerere remembers how a conflict was resolved, so the same conflict is not solved by hand on every upgrade.
    // --no-ff: the version file needs a merge commit to land in, even when the merge could fast-forward.
    git(['-c', 'rerere.enabled=true', 'merge', '--no-ff', '--no-commit', ...args]);
  } catch (error) {
    const conflicts = lines(git(['diff', '--name-only', '--diff-filter=U']));
    if (conflicts.length === 0) {
      console.error(`error: git merge failed: ${stderrOf(error)}`);
    } else {
      stageVersion(version);
      console.error(`error: the merge stopped on ${conflicts.length} conflicting file${conflicts.length === 1 ? '' : 's'}:`);
      for (const file of conflicts) console.error(` - ${file}`);
      console.error(`fix: resolve them and commit (${VERSION_FILE} is staged and lands with your merge commit), or undo with: git merge --abort`);
    }
    process.exit(1);
  }
  stageVersion(version);
  try {
    // --no-verify: concluding the merge does not run this repository's pre-commit hook on the template's files, as
    // the plain `git merge` this tool ran before never did.
    git(['commit', '--no-edit', '--no-verify']);
  } catch (error) {
    fail(`git commit of the merge failed: ${stderrOf(error)}`, 'the merge is staged: git commit, or undo with git merge --abort');
  }
}

/** `--to <value>` or `--to=<value>`; null when absent. */
function toArgument(argv: string[]): string | null {
  const index = argv.findIndex((arg) => arg === '--to' || arg.startsWith('--to='));
  if (index === -1) return null;
  const arg = argv[index] ?? '';
  const value = arg.startsWith('--to=') ? arg.slice('--to='.length) : argv[index + 1];
  if (!value || value.startsWith('-')) return fail('--to needs a release tag (--to v1.2.0) or main');
  return value;
}

function main(): void {
  const argv = process.argv.slice(2);
  const apply = argv.includes('--apply');
  const bridge = argv.includes('--bridge');
  const toArg = toArgument(argv);
  const { state, releaseTags } = gather(toArg, bridge);
  const plan = planUpgrade(state);
  for (const blocker of plan.blockers) console.error(`error: ${blocker}`);
  if (plan.blockers.length > 0) process.exit(1);
  const label = state.target;
  const target = refOf(label);
  const message = ['-m', `Merge template ${label}`];
  const to = toArg === null ? '' : ` --to ${toArg}`;
  if (bridge) {
    if (state.related) {
      console.log('already connected to the template history: nothing to bridge');
      return;
    }
    const differing = lines(git(['diff', '--name-only', '--no-renames', 'HEAD', target])).length;
    if (!argv.includes('--yes')) {
      console.log(
        `bridging records ${label} as merged and keeps every file of yours. ${differing} file${differing === 1 ? '' : 's'} differ between your ${state.branch} and the template today; none of those differences will ever be merged.`,
      );
      console.log(`see them: git diff --stat HEAD ${target}`);
      console.log(`next: npm run upgrade --${to} --bridge --yes   (on the branch you deploy from)`);
      return;
    }
    merge([...message, '-s', 'ours', '--allow-unrelated-histories', target], versionOf(label, releaseTags));
    console.log(`bridged: ${label} is now recorded as merged and no file of yours changed. next: npm run upgrade`);
    return;
  }
  for (const line of plan.lines) console.log(line);
  if (!state.related || state.behind === 0) return;
  const reminder = catalogReminder(state.newMigrations, catalogModes());
  if (reminder) console.log(`note: ${reminder}`);
  const ack = plan.required.length > 0 ? ' --ack-required' : '';
  // The next command names the target previewed, so a release published in between is not merged unread.
  const pin = ` --to ${toArg ?? (label === MAIN ? 'main' : label)}`;
  if (!apply) {
    console.log(`preview only. To see the changes: git log --oneline HEAD..${target}`);
    console.log(`next: npm run upgrade --${pin} --apply${ack}`);
    return;
  }
  if (plan.required.length > 0 && !argv.includes('--ack-required')) {
    fail(
      `nothing merged: ${plan.required.length} required action${plan.required.length === 1 ? '' : 's'} up to ${label} (listed above)`,
      `do the ones to do before merging, then: npm run upgrade --${pin} --apply${ack}`,
    );
  }
  console.log(`merging ${label} from ${git(['remote', 'get-url', UPSTREAM_REMOTE])}`);
  const version = versionOf(label, releaseTags);
  merge([...message, target], version);
  console.log(`merged${version ? `; ${VERSION_FILE} is now ${version}` : ''}. next: npm ci && npm run doctor && npm test, then push; your build applies any new migrations.`);
  if (reminder) console.log(`next, before the deploy: ${reminder}`);
}

if (import.meta.main) main();
