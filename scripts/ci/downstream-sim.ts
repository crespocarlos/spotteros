#!/usr/bin/env node
/**
 * Plays a deployment that took the previous release and now takes this commit: the evidence that a template change
 * keeps the downstream contract (docs/customization-surface.md). Run by the `downstream` job of ci.yml, in the template
 * repository only: it is not meant for a deployment's own repository. HEAD tracking a surface file fails at once.
 *
 *   node scripts/ci/downstream-sim.ts                 # the newest v* tag before HEAD, merged with HEAD
 *   node scripts/ci/downstream-sim.ts --tag v0.3.0    # another starting release
 *   node scripts/ci/downstream-sim.ts --keep          # leave the temporary worktree for a look after a failure
 *
 * Steps, in a temporary git worktree of this repository:
 *  1. check out the release tag (none before HEAD: a skip, exit 0);
 *  2. commit what a deployment typically owns: its own `instance/spotter.config.json` (another name, a light theme,
 *     other operator facts), `instance/logo.svg`, and the overlays `instance/exercises.json` (one exercise's cues) and
 *     `instance/equipment.json` (one item of its own);
 *  3. merge HEAD with `git merge --no-edit` (no rerere, no hooks, no signing) and require zero conflicts, a clean
 *     tree and the `instance/` files exactly as written;
 *  4. `npm ci`; the catalog syncs as `npm run upgrade` tells a deployment (both gen scripts with `--next`, into
 *     `instance/migrations/`) and the deploy guard `npm run migrate` applies (`node db/catalog-sync.ts`); the frontend
 *     build, which must ship the deployment's item; the bundle budget; the exercise bank check; and `npm run doctor`
 *     with no environment file and a `gh` that is signed out (warnings only, no network): the build and doctor must
 *     show the deployment's name and logo.
 * The worktree is removed at the end, whatever happened. Exit 1 on any failure, with `error:` lines naming it.
 */
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { SURFACE } from '../upgrade.ts';

/** The deployment's config: every section differs from the example, and each value passes the build's checks. */
export const SIM_CONFIG = {
  $schema: './spotter.config.schema.json',
  brand: { name: 'Ironleaf Training', shortName: 'Ironleaf' },
  theme: { mode: 'light', accent: '#0f766e', appBg: '#fafaf9' },
  operator: {
    description: 'a training app run by a small gym for its members',
    model: { company: 'Mistral AI', product: '' },
    hosting: 'Netlify',
    database: 'Supabase',
    mailProvider: 'Postmark',
    backups: { enabled: false },
  },
} as const;

/** The deployment's logo: square, shapes only, so `checkLogo` (scripts/icons.ts) accepts it. */
export const SIM_LOGO = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">
  <title>Ironleaf Training</title>
  <rect width="512" height="512" rx="96" fill="#0f766e"/>
  <path d="M256 96c-88 64-120 160-96 256 64-8 120-56 136-136-24 48-56 88-104 112 8-88 40-168 64-232z" fill="#ffffff"/>
</svg>
`;

/** The exercise overlay: one template exercise's cues in the gym's own words (cues are not in the database, so no sync). */
export const SIM_EXERCISE_ID = 'push-up';
export const SIM_CUES = 'Hands under the shoulders, body in one straight line. At our gym, use the low bar for the easier version.';
export const SIM_EXERCISES = { override: { [SIM_EXERCISE_ID]: { cues: SIM_CUES } } };

/** The equipment overlay: one item of the gym's own, which needs a sync of `equipment_catalog` in instance/migrations/. */
export const SIM_ITEM = { key: 'ironleaf_sled_track', label: 'Ironleaf Sled Track', category: 'Accessories' };
export const SIM_EQUIPMENT = { add: [SIM_ITEM] };

/** What the simulated deployment commits on top of the tag, by path. */
const DOWNSTREAM_FILES = ['instance/spotter.config.json', 'instance/logo.svg', 'instance/exercises.json', 'instance/equipment.json'];

/** The newest `vX.Y.Z` tag of the list (version order, not text order); null when there is none. Pre-releases are skipped. */
export function previousReleaseTag(tags: string[]): string | null {
  const releases = tags.flatMap((tag) => {
    const m = /^v(\d+)\.(\d+)\.(\d+)$/.exec(tag.trim());
    return m ? [{ tag: tag.trim(), parts: [Number(m[1]), Number(m[2]), Number(m[3])] as const }] : [];
  });
  releases.sort((a, b) => b.parts[0] - a.parts[0] || b.parts[1] - a.parts[1] || b.parts[2] - a.parts[2]);
  return releases[0]?.tag ?? null;
}

/** One `error:` line per conflicted file. The deployment writes only files it owns, so each one breaks the contract. */
export function describeConflicts(files: string[]): string[] {
  return files.map((file) =>
    SURFACE.some((p) => p.test(file))
      ? `error: conflict in ${file}: a file a deployment owns; the template must not track or change it (docs/customization-surface.md)`
      : `error: conflict in ${file}: the simulated deployment writes only files of the surface; a conflict here means DOWNSTREAM_FILES and SURFACE disagree`,
  );
}

/** The surface files among the files HEAD tracks: the template must track none (only the template runs this job). */
export const trackedSurface = (files: string[]): string[] => files.filter((file) => SURFACE.some((p) => p.test(file)));

export type MergeResult = { ok: true; tagCommit: string; mergeCommit: string; templateFiles: number } | { ok: false; errors: string[] };

const GIT_CONFIG = ['-c', 'rerere.enabled=false', '-c', 'commit.gpgsign=false', '-c', 'core.hooksPath=/dev/null', '-c', 'user.name=downstream-sim', '-c', 'user.email=downstream-sim@example.invalid'];
/** The environment without the variables a git hook sets, so each call acts on the repository of its `cwd`. */
export const gitEnv = (): NodeJS.ProcessEnv => {
  const env = { ...process.env };
  for (const name of ['GIT_DIR', 'GIT_WORK_TREE', 'GIT_INDEX_FILE', 'GIT_COMMON_DIR', 'GIT_OBJECT_DIRECTORY', 'GIT_PREFIX']) delete env[name];
  return env;
};
const git = (cwd: string, args: string[]): string => execFileSync('git', [...GIT_CONFIG, ...args], { cwd, env: gitEnv(), encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();

/**
 * Steps 1 to 3 in `dir`, a new worktree of `repo`: the tag, the deployment's commit, the merge of `head`. Git only,
 * so a test runs it on a small repository. Leaves the worktree for the caller to build and remove.
 */
export function simulateMerge(repo: string, tag: string, head: string, dir: string): MergeResult {
  git(repo, ['worktree', 'add', '--detach', dir, `${tag}^{commit}`]);
  const tagCommit = git(dir, ['rev-parse', 'HEAD']);
  const json = (value: unknown): string => `${JSON.stringify(value, null, 2)}\n`;
  const written = new Map<string, string>([
    ['instance/spotter.config.json', json(SIM_CONFIG)],
    ['instance/logo.svg', SIM_LOGO],
    ['instance/exercises.json', json(SIM_EXERCISES)],
    ['instance/equipment.json', json(SIM_EQUIPMENT)],
  ]);
  for (const [path, text] of written) writeFileSync(join(dir, path), text);
  // -f: the template's .gitignore lists the instance files; a deployment keeps them with `git add -f` (instance/README.md).
  git(dir, ['add', '-f', ...DOWNSTREAM_FILES]);
  git(dir, ['commit', '--no-verify', '-m', 'downstream: own name, theme, operator facts, logo, one cue and one item']);
  const templateFiles = git(dir, ['diff', '--name-only', `${tagCommit}...${head}`])
    .split('\n')
    .filter(Boolean).length;

  try {
    git(dir, ['merge', '--no-edit', '--no-ff', '--no-verify', head]);
  } catch (error) {
    const conflicts = git(dir, ['diff', '--name-only', '--diff-filter=U']).split('\n').filter(Boolean);
    const detail = (error as { stderr?: string }).stderr?.trim() || (error as Error).message;
    return { ok: false, errors: conflicts.length > 0 ? describeConflicts(conflicts) : [`error: git merge failed: ${detail}`] };
  }
  const errors: string[] = [];
  const status = git(dir, ['status', '--porcelain']);
  if (status) errors.push(`error: the merge left the tree unclean:\n${status}`);
  for (const [path, text] of written) {
    if (readFileSync(join(dir, path), 'utf8') !== text) errors.push(`error: the merge changed ${path} without a conflict: a template change rewrote a file the deployment owns`);
  }
  if (errors.length > 0) return { ok: false, errors };
  return { ok: true, tagCommit, mergeCommit: git(dir, ['rev-parse', 'HEAD']), templateFiles };
}

const seconds = (since: number): string => `${Math.round((performance.now() - since) / 1000)} s`;
/** A collapsible log section on GitHub Actions; a plain heading elsewhere. */
const group = (label: string): void => console.log(process.env.GITHUB_ACTIONS === 'true' ? `::group::${label}` : `\n--- ${label}`);
const endGroup = (): void => {
  if (process.env.GITHUB_ACTIONS === 'true') console.log('::endgroup::');
};

/** Not secrets: the values the build needs to keep the Supabase client in (scripts/check-budget.ts). */
const SUPABASE_PLACEHOLDERS: NodeJS.ProcessEnv = { VITE_SUPABASE_URL: 'https://x.supabase.co', VITE_SUPABASE_ANON_KEY: 'x' };

/** Runs a command in the merged tree with its output shown; false when it failed. */
function step(dir: string, label: string, command: string, args: string[], extraEnv: NodeJS.ProcessEnv = {}): boolean {
  const started = performance.now();
  group(label);
  const result = spawnSync(command, args, { cwd: dir, stdio: 'inherit', env: { ...process.env, SPOTTER_NO_DOTENV: '1', HUSKY: '0', ...extraEnv } });
  endGroup();
  const ok = result.status === 0;
  console.log(`${ok ? 'ok   ' : 'FAIL '} ${label} (${seconds(started)})`);
  return ok;
}

/** `npm run doctor` with no environment file and a signed-out `gh`: its warnings are expected, a failure is not. */
function doctor(dir: string): string[] {
  const ghConfig = mkdtempSync(join(tmpdir(), 'downstream-sim-gh-'));
  const env: NodeJS.ProcessEnv = { ...process.env, SPOTTER_NO_DOTENV: '1', GH_CONFIG_DIR: ghConfig, GH_PROMPT_DISABLED: '1' };
  for (const name of ['GH_TOKEN', 'GITHUB_TOKEN', 'GH_ENTERPRISE_TOKEN', 'GITHUB_ENTERPRISE_TOKEN']) delete env[name];
  const started = performance.now();
  const result = spawnSync('node', ['scripts/doctor.ts'], { cwd: dir, encoding: 'utf8', env });
  rmSync(ghConfig, { recursive: true, force: true });
  const out = `${result.stdout ?? ''}${result.stderr ?? ''}`;
  group('npm run doctor');
  console.log(out.trimEnd());
  endGroup();
  const errors: string[] = [];
  if (result.status !== 0) errors.push(`error: npm run doctor exited ${result.status}`);
  if (!out.includes(`brand "${SIM_CONFIG.brand.name}" from the own file`)) errors.push("error: doctor did not report the deployment's own config");
  if (!out.includes('rendered from instance/logo.svg')) errors.push("error: doctor did not report the deployment's own logo");
  console.log(`${errors.length === 0 ? 'ok   ' : 'FAIL '} npm run doctor (${seconds(started)})`);
  return errors;
}

/** The built manifest carries the deployment's name, so the build read its config. */
function manifestName(dir: string): string[] {
  try {
    const manifest = JSON.parse(readFileSync(join(dir, 'frontend', 'dist', 'manifest.webmanifest'), 'utf8')) as { name?: unknown };
    return manifest.name === SIM_CONFIG.brand.name ? [] : [`error: the built manifest is named ${JSON.stringify(manifest.name)}, not "${SIM_CONFIG.brand.name}"`];
  } catch (error) {
    return [`error: cannot read the built manifest: ${(error as Error).message}`];
  }
}

/** The built app lists the deployment's own equipment item, so the build read `instance/equipment.json`. */
function itemShipped(dir: string): string[] {
  const assets = join(dir, 'frontend', 'dist', 'assets');
  const found = readdirSync(assets).some((file) => file.endsWith('.js') && readFileSync(join(assets, file), 'utf8').includes(SIM_ITEM.label));
  return found ? [] : [`error: the built app does not list "${SIM_ITEM.label}" from instance/equipment.json`];
}

function main(): void {
  const { values } = parseArgs({ options: { tag: { type: 'string' }, keep: { type: 'boolean', default: false } } });
  const started = performance.now();
  const repo = git(process.cwd(), ['rev-parse', '--show-toplevel']);
  const owned = trackedSurface(git(repo, ['ls-tree', '-r', '--name-only', 'HEAD']).split('\n'));
  if (owned.length > 0) {
    console.error(`error: HEAD tracks ${owned.join(', ')}: files a deployment owns; the template must not track them (docs/customization-surface.md)`);
    process.exit(1);
  }
  if (git(repo, ['rev-parse', '--is-shallow-repository']) === 'true') {
    console.error('error: shallow clone: the simulation needs the history and the tags (actions/checkout with fetch-depth: 0)');
    process.exit(1);
  }
  const head = git(repo, ['rev-parse', 'HEAD']);
  let tag = values.tag ?? null;
  if (tag === null) {
    let tags: string[] = [];
    try {
      tags = git(repo, ['tag', '--merged', 'HEAD^', '--list', 'v*']).split('\n');
    } catch (error) {
      console.log(`skip: HEAD has no parent, so no release comes before it (${(error as { stderr?: string }).stderr?.trim() || (error as Error).message})`);
      return;
    }
    tag = previousReleaseTag(tags);
    if (tag === null) {
      console.log('skip: no vX.Y.Z tag before HEAD; the simulation starts with the first release');
      return;
    }
  }

  const dir = mkdtempSync(join(tmpdir(), 'downstream-sim-'));
  rmSync(dir, { recursive: true });
  let errors: string[] = [];
  try {
    console.log(`downstream-sim: ${tag} + own config, logo, one cue and one item, merging HEAD ${head.slice(0, 12)} in ${dir}`);
    const merged = simulateMerge(repo, tag, head, dir);
    if (!merged.ok) {
      errors = merged.errors;
    } else {
      console.log(`ok    merge: no conflicts, ${merged.templateFiles} files changed by the template since ${tag} (${merged.tagCommit.slice(0, 12)})`);
      const steps: [string, string, string[], NodeJS.ProcessEnv?][] = [
        ['npm ci', 'npm', ['ci', '--no-audit', '--no-fund']],
        // What a deployment with overlays runs after each upgrade, then the check `npm run migrate` refuses on.
        ['equipment sync', 'node', ['db/gen-equipment-migration.ts', '--next']],
        ['guidance sync', 'node', ['db/gen-guidance-migration.ts', '--next']],
        ['deploy guard', 'node', ['db/catalog-sync.ts']],
        // Placeholder Supabase settings, as ci.yml's build job: without them the build leaves the client out and the
        // bundle budget refuses to measure it.
        ['frontend build', 'npm', ['run', 'build', '-w', 'frontend'], SUPABASE_PLACEHOLDERS],
        ['bundle budget', 'npm', ['run', 'check:budget']],
        ['exercise bank', 'npm', ['run', 'validate:exercises']],
      ];
      for (const [label, command, args, extraEnv] of steps) {
        if (!step(dir, label, command, args, extraEnv)) {
          errors.push(`error: ${label} failed on the merged tree`);
          break;
        }
        if (label === 'frontend build') errors.push(...manifestName(dir), ...itemShipped(dir));
      }
      if (errors.length === 0) errors.push(...doctor(dir));
    }
  } catch (error) {
    errors.push(`error: ${(error as Error).message}`);
  } finally {
    if (values.keep) {
      console.log(`kept: ${dir} (remove it with git worktree remove --force ${dir})`);
    } else {
      try {
        git(repo, ['worktree', 'remove', '--force', dir]);
      } catch (error) {
        console.warn(`warning: could not remove the worktree ${dir}: ${(error as Error).message}`);
      }
    }
  }
  if (errors.length > 0) {
    for (const line of errors) console.error(line);
    console.error(`downstream-sim: FAILED from ${tag} in ${seconds(started)}`);
    process.exit(1);
  }
  console.log(`downstream-sim: passed from ${tag} in ${seconds(started)}: zero conflicts, build, budget and doctor green`);
}

if (import.meta.main) main();
