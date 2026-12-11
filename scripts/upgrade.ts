#!/usr/bin/env node
/**
 * Takes the template's later changes into this repository. A preview by default, like the other operator tools.
 *
 *   npm run upgrade                  # fetch the template and say what a merge would bring; changes nothing
 *   npm run upgrade -- --apply       # merge `upstream/main` (a merge commit, never a rebase or a force)
 *   npm run upgrade -- --bridge      # once, when this repository shares no history with the template (add --yes to do it)
 *
 * It refuses on a dirty working tree and when no `upstream` remote exists (`npm run upstream:link`). Your own
 * `instance/spotter.config.json` is never part of the template, so it cannot conflict.
 *
 * A repository made with GitHub's "Use this template", or from a history-free export of the template, has no
 * common ancestor with it, and a plain merge would conflict on every file. `--bridge` records the template's
 * current `main` as already merged and keeps every file of yours as it is (`git merge -s ours`), so that later
 * merges only bring what the template changed afterwards. Run it right after you create the repository, or after
 * you have brought your tree level with the template by hand: whatever the template has and you lack at that
 * moment is not merged later.
 */
import { execFileSync } from 'node:child_process';
import { BASELINE, REPLACED_BY_BASELINE } from '../db/baseline.ts';
import { nameProblems, SQL_FILE } from '../db/migration-files.ts';
import { UPSTREAM_REMOTE } from './upstream.ts';

export interface UpgradeState {
  dirty: boolean;
  branch: string | null;
  hasUpstream: boolean;
  /** False when this branch and `upstream/main` have no common ancestor. */
  related: boolean;
  /** Commits on `upstream/main` that this branch does not have. */
  behind: number;
  /** Migration files the merge would add. */
  newMigrations: string[];
  /** Files in `db/migrations/` that the merge would change or remove but this repository already has (an applied migration must never change). */
  changedMigrations: string[];
  /** What the runner would refuse in `db/migrations/` after the merge, each with its fix (`postMergeMigrationProblems`). */
  migrationProblems: string[];
  /** When the template ships the schema baseline and this branch does not: the files it replaced that this branch lacks (taking the template would leave no way to apply them). */
  missingReplacedMigrations: string[];
  /** Of those, the ones the common ancestor had: deleted on this branch, so merging v0.3.0 does not bring them back. */
  missingDeletedHere: string[];
  /** Files the merge would change that run with your credentials or build: workflows, package files, netlify.toml, hooks. */
  sensitiveFiles: string[];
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
const GENERATED: [RegExp, string][] = [
  [/_(guidance_sync|exercise_guidance)\.sql$/, 'node db/gen-guidance-migration.ts --next'],
  [/_equipment_catalog\.sql$/, 'node db/gen-equipment-migration.ts --next'],
];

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

/** Paths whose content runs on your machine (`npm ci`), in your CI with your secrets, or in your production build. */
const SENSITIVE = [/^package(-lock)?\.json$/, /^netlify\.toml$/, /^\.github\//, /^\.husky\//];

/** The changed files that deserve a read before a merge. */
export function sensitiveChanges(files: string[]): string[] {
  return files.filter((file) => SENSITIVE.some((pattern) => pattern.test(file)));
}

export interface UpgradePlan {
  blockers: string[];
  lines: string[];
}

/** What to tell the operator, from the facts git gave. Pure, so a test can run it. */
export function planUpgrade(state: UpgradeState): UpgradePlan {
  const blockers: string[] = [];
  if (!state.hasUpstream) blockers.push(`no "${UPSTREAM_REMOTE}" remote: run npm run upstream:link`);
  if (state.branch === null) blockers.push('detached HEAD: check out the branch you deploy from');
  if (state.dirty) blockers.push('uncommitted changes: commit or stash them first');
  const lines: string[] = [];
  if (blockers.length > 0) return { blockers, lines };
  const missing = state.missingReplacedMigrations;
  if (missing.length > 0) {
    const restore = `git checkout v0.3.0 -- ${missing.map((name) => `db/migrations/${name}`).join(' ')}`;
    const how = !state.related
      ? `this repository shares no history with the template, so take them from the tag v0.3.0 by hand (${restore}), commit, deploy`
      : state.missingDeletedHere.length > 0
        ? `merging v0.3.0 will not restore ${state.missingDeletedHere.join(', ')} (deleted on this branch): restore by hand (${restore}), commit, deploy`
        : 'merge the template tag v0.3.0 first (git merge v0.3.0) and deploy it, so its build applies them';
    blockers.push(
      `the template replaced migrations 001 to 018 with one baseline file, and this branch lacks ${missing.join(', ')}: ${how}, then run this again (docs/runbooks/migrations.md, "The schema baseline")`,
    );
    return { blockers, lines };
  }
  if (state.migrationProblems.length > 0) {
    blockers.push(...state.migrationProblems.map((p) => `after the merge every build would refuse db/migrations/: ${p} (docs/runbooks/migrations.md, "Your own migrations")`));
    return { blockers, lines };
  }
  if (!state.related) {
    lines.push('this repository shares no history with the template (made with "Use this template", or from a history-free export).');
    lines.push('a plain merge would conflict on every file. First time: npm run upgrade -- --bridge (it lists what it would skip and asks for --yes; read the header of scripts/upgrade.ts).');
    lines.push('already bridged before? Then the template rewrote its history. Do NOT bridge again: that would skip every change in the rewrite. Read `git log upstream/main` and merge by hand.');
    return { blockers, lines };
  }
  if (state.behind === 0) {
    lines.push('already up to date with the template');
    return { blockers, lines };
  }
  lines.push(`${state.behind} new commit${state.behind === 1 ? '' : 's'} from the template`);
  if (state.newMigrations.length > 0) {
    lines.push(
      `${state.newMigrations.length} new migration${state.newMigrations.length === 1 ? '' : 's'} (applied by your next production build, before the frontend deploys): ${state.newMigrations.join(', ')}`,
    );
  }
  if (state.changedMigrations.length > 0) {
    lines.push(`warning: the template changed migrations you already have: ${state.changedMigrations.join(', ')}. An applied migration is never edited, so read the diff before merging.`);
  }
  if (state.sensitiveFiles.length > 0) {
    lines.push(`review before merging: these files run with your credentials or in your build (npm ci, CI with your secrets, the production build): ${state.sensitiveFiles.join(', ')}`);
  }
  if (state.divergedFiles.length > 0) {
    lines.push(
      `warning: you and the template both changed ${state.divergedFiles.length} file${state.divergedFiles.length === 1 ? '' : 's'} outside the customization surface (docs/customization-surface.md); expect conflicts: ${state.divergedFiles.join(', ')}`,
    );
  }
  return { blockers, lines };
}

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

/** True when HEAD and upstream/main share an ancestor. `git merge-base` exits 1 for "none"; any other failure is an error, never "unrelated". */
function isRelated(): boolean {
  try {
    git(['merge-base', 'HEAD', `${UPSTREAM_REMOTE}/main`]);
    return true;
  } catch (error) {
    if ((error as { status?: number }).status === 1) return false;
    return fail(`git merge-base failed: ${stderrOf(error)}`);
  }
}

/** The migration file names in `db/migrations/` at a revision. */
const migrationsAt = (rev: string): Set<string> => new Set(lines(git(['ls-tree', '--name-only', rev, 'db/migrations/'])).map((f) => f.replace('db/migrations/', '')));

function gather(): UpgradeState {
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
    related: true,
    behind: 0,
    newMigrations: [],
    changedMigrations: [],
    migrationProblems: [],
    missingReplacedMigrations: [],
    missingDeletedHere: [],
    sensitiveFiles: [],
    divergedFiles: [],
  };
  if (!hasUpstream || dirty || state.branch === null) return state;
  if (git(['rev-parse', '--is-shallow-repository']) === 'true') fail('this is a shallow clone, so the shared history cannot be checked', 'git fetch --unshallow, then run this again');
  try {
    git(['fetch', '--tags', '--quiet', UPSTREAM_REMOTE]);
  } catch (error) {
    fail(`git fetch ${UPSTREAM_REMOTE} failed: ${stderrOf(error)}`, 'check the network and the remote address: git remote get-url upstream');
  }
  try {
    git(['rev-parse', '--verify', '--quiet', `${UPSTREAM_REMOTE}/main`]);
  } catch {
    fail(`the template has no "main" branch at ${git(['remote', 'get-url', UPSTREAM_REMOTE])}`, "this tool follows the template's main branch; link a repository that has one");
  }
  // Taking a template that ships the baseline (by merge or by bridge) deletes the files it replaced: this branch must have them all first.
  const mine = migrationsAt('HEAD');
  if (migrationsAt(`${UPSTREAM_REMOTE}/main`).has(BASELINE) && !mine.has(BASELINE)) {
    state.missingReplacedMigrations = REPLACED_BY_BASELINE.filter((name) => !mine.has(name));
  }
  state.related = isRelated();
  if (!state.related) return state;
  state.behind = Number(git(['rev-list', '--count', `HEAD..${UPSTREAM_REMOTE}/main`]));
  state.sensitiveFiles = sensitiveChanges(lines(git(['diff', '--name-only', '--no-renames', `HEAD...${UPSTREAM_REMOTE}/main`])));
  try {
    const base = git(['merge-base', 'HEAD', `${UPSTREAM_REMOTE}/main`]);
    // quotePath=false keeps non-ASCII names unquoted, so the surface patterns and the two lists compare as written.
    const changed = (to: string): string[] => lines(git(['-c', 'core.quotePath=false', 'diff', '--name-only', '--no-renames', base, to]));
    state.divergedFiles = divergedOutsideSurface(changed('HEAD'), changed(`${UPSTREAM_REMOTE}/main`));
    const inBase = migrationsAt(base);
    state.missingDeletedHere = state.missingReplacedMigrations.filter((name) => inBase.has(name));
  } catch (error) {
    fail(`could not compare your changes with the template's: ${stderrOf(error)}`, 'run git fetch upstream and try again');
  }
  try {
    const removed = new Set<string>();
    for (const change of lines(git(['diff', '--name-status', '--no-renames', `HEAD...${UPSTREAM_REMOTE}/main`, '--', 'db/migrations']))) {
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
    const differing = state.newMigrations.filter((file) => mine.has(file) && blob('HEAD', file) !== blob(`${UPSTREAM_REMOTE}/main`, file));
    state.migrationProblems = postMergeMigrationProblems({ mine: kept, incoming: state.newMigrations, template: migrationsAt(`${UPSTREAM_REMOTE}/main`), differing });
  } catch (error) {
    fail(`could not compare your migrations with the template's: ${stderrOf(error)}`, 'run git fetch upstream and try again');
  }
  return state;
}

function merge(args: string[]): void {
  try {
    // rerere remembers how a conflict was resolved, so the same conflict is not solved by hand on every upgrade.
    git(['-c', 'rerere.enabled=true', 'merge', '--no-edit', ...args]);
  } catch (error) {
    const conflicts = lines(git(['diff', '--name-only', '--diff-filter=U']));
    if (conflicts.length === 0) {
      console.error(`error: git merge failed: ${(error as { stderr?: string }).stderr?.trim() || (error as Error).message}`);
    } else {
      console.error(`error: the merge stopped on ${conflicts.length} conflicting file${conflicts.length === 1 ? '' : 's'}:`);
      for (const file of conflicts) console.error(` - ${file}`);
      console.error('fix: resolve them and commit, or undo with: git merge --abort');
    }
    process.exit(1);
  }
}

function main(): void {
  const apply = process.argv.includes('--apply');
  const bridge = process.argv.includes('--bridge');
  const state = gather();
  const plan = planUpgrade(state);
  for (const blocker of plan.blockers) console.error(`error: ${blocker}`);
  if (plan.blockers.length > 0) process.exit(1);
  if (bridge) {
    if (state.related) {
      console.log('already connected to the template history: nothing to bridge');
      return;
    }
    const differing = lines(git(['diff', '--name-only', '--no-renames', 'HEAD', `${UPSTREAM_REMOTE}/main`])).length;
    if (!process.argv.includes('--yes')) {
      console.log(
        `bridging records ${UPSTREAM_REMOTE}/main as merged and keeps every file of yours. ${differing} file${differing === 1 ? '' : 's'} differ between your ${state.branch} and the template today; none of those differences will ever be merged.`,
      );
      console.log(`see them: git diff --stat HEAD ${UPSTREAM_REMOTE}/main`);
      console.log('next: npm run upgrade -- --bridge --yes   (on the branch you deploy from)');
      return;
    }
    merge(['-s', 'ours', '--allow-unrelated-histories', `${UPSTREAM_REMOTE}/main`]);
    console.log('bridged: the template history is now recorded as merged and no file of yours changed. next: npm run upgrade');
    return;
  }
  for (const line of plan.lines) console.log(line);
  if (!state.related || state.behind === 0) return;
  if (!apply) {
    console.log(`preview only. To see the changes: git log --oneline HEAD..${UPSTREAM_REMOTE}/main`);
    console.log('next: npm run upgrade -- --apply');
    return;
  }
  console.log(`merging ${git(['remote', 'get-url', UPSTREAM_REMOTE])} (code you will run with your secrets: only link a template you trust)`);
  merge([`${UPSTREAM_REMOTE}/main`]);
  console.log('merged. next: npm ci && npm run doctor && npm test, then push; your build applies any new migrations.');
}

if (import.meta.main) main();
