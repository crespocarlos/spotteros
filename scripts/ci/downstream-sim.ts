#!/usr/bin/env node
/**
 * Plays a deployment that took the previous release and now takes this commit: the evidence that a template change
 * keeps the downstream contract (docs/customization-surface.md). Run by the `downstream` job of ci.yml.
 *
 *   node scripts/ci/downstream-sim.ts                 # the newest v* tag before HEAD, merged with HEAD
 *   node scripts/ci/downstream-sim.ts --tag v0.3.0    # another starting release
 *   node scripts/ci/downstream-sim.ts --keep          # leave the temporary worktree for a look after a failure
 *
 * Steps, in a temporary git worktree of this repository:
 *  1. check out the release tag (none before HEAD: a skip, exit 0);
 *  2. commit what a deployment typically owns or patches: its own `instance/spotter.config.json` (another name, a
 *     light theme, other operator facts), `instance/logo.svg`, and one exercise's cues in `data/exercises.json`;
 *  3. merge HEAD with `git merge --no-edit` (no rerere, no hooks, no signing) and require zero conflicts, a clean
 *     tree, and the deployment's files exactly as it wrote them;
 *  4. `npm ci`, the frontend build, the bundle budget, the exercise bank check, and `npm run doctor` with no
 *     environment file and a `gh` that is signed out (warnings only, no network): the build and doctor must show the
 *     deployment's name and logo.
 * The worktree is removed at the end, whatever happened. Exit 1 on any failure, with `error:` lines naming it.
 */
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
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

/** The one data patch: this exercise's cues in the gym's own words (cues are not in the database, so no migration). */
export const SIM_EXERCISE_ID = 'push-up';
export const SIM_CUES = 'Hands under the shoulders, body in one straight line. At our gym, use the low bar for the easier version.';

/** What the simulated deployment commits on top of the tag, by path. */
const DOWNSTREAM_FILES = ['instance/spotter.config.json', 'instance/logo.svg', 'data/exercises.json'];

/** The newest `vX.Y.Z` tag of the list (version order, not text order); null when there is none. Pre-releases are skipped. */
export function previousReleaseTag(tags: string[]): string | null {
  const releases = tags.flatMap((tag) => {
    const m = /^v(\d+)\.(\d+)\.(\d+)$/.exec(tag.trim());
    return m ? [{ tag: tag.trim(), parts: [Number(m[1]), Number(m[2]), Number(m[3])] as const }] : [];
  });
  releases.sort((a, b) => b.parts[0] - a.parts[0] || b.parts[1] - a.parts[1] || b.parts[2] - a.parts[2]);
  return releases[0]?.tag ?? null;
}

/**
 * `data/exercises.json` with the cues of exercise `id` set to `cues` (no `"` or `\`), every other line unchanged (a
 * reformatted file would conflict with any template edit). Throws when the exercise or its cues line is missing.
 */
export function setCues(json: string, id: string, cues: string): string {
  const lines = json.split('\n');
  const start = lines.findIndex((l) => l.trim() === `"id": "${id}",`);
  if (start === -1) throw new Error(`data/exercises.json: no exercise "${id}"; pick another SIM_EXERCISE_ID`);
  for (let i = start + 1; i < lines.length; i++) {
    const line = lines[i] ?? '';
    if (/^\s*"id":/.test(line)) break;
    const m = /^(\s*"cues": ")(?:[^"\\]|\\.)*(",?)$/.exec(line);
    if (m) {
      lines[i] = `${m[1]}${cues}${m[2]}`;
      return lines.join('\n');
    }
  }
  throw new Error(`data/exercises.json: exercise "${id}" has no one-line "cues"`);
}

/** One `error:` line per conflicted file, saying whether it broke the contract or hit the data patch. */
export function describeConflicts(files: string[]): string[] {
  return files.map((file) =>
    SURFACE.some((p) => p.test(file))
      ? `error: conflict in ${file}: a file a deployment owns; the template must not track or change it (docs/customization-surface.md)`
      : `error: conflict in ${file}: the template changed the lines the simulated deployment patched; a deployment with the same patch conflicts too. Keep the change and move the simulated patch (SIM_EXERCISE_ID) only if that is acceptable, and say so in the CHANGELOG`,
  );
}

/** The errors when the merged bank no longer parses or lost the deployment's cues on SIM_EXERCISE_ID. */
export function patchKept(mergedBank: string): string[] {
  let rows: unknown;
  try {
    rows = JSON.parse(mergedBank);
  } catch (error) {
    return [`error: data/exercises.json no longer parses after the merge: ${(error as Error).message}`];
  }
  const row = Array.isArray(rows) ? (rows as { id?: unknown; cues?: unknown }[]).find((r) => r?.id === SIM_EXERCISE_ID) : undefined;
  return row?.cues === SIM_CUES ? [] : [`error: the merge lost the deployment's cues on "${SIM_EXERCISE_ID}" in data/exercises.json without a conflict`];
}

const surfaceFiles = (files: string[]): string[] => files.filter((file) => SURFACE.some((p) => p.test(file)));

/**
 * Whether to simulate, from the files the base (HEAD^) and HEAD track. A base that tracks a surface file is a
 * deployment's own repository (it keeps its config with `git add -f`): skip. A HEAD that starts tracking one is a
 * template change that breaks the contract: fail. A null base (no parent) never skips.
 */
export function surfaceDecision(baseFiles: string[] | null, headFiles: string[]): { action: 'run' } | { action: 'skip' | 'fail'; files: string[] } {
  const base = surfaceFiles(baseFiles ?? []);
  if (base.length > 0) return { action: 'skip', files: base };
  const head = surfaceFiles(headFiles);
  return head.length > 0 ? { action: 'fail', files: head } : { action: 'run' };
}

export type MergeResult = { ok: true; tagCommit: string; mergeCommit: string; templateFiles: number } | { ok: false; errors: string[] };

const GIT_CONFIG = ['-c', 'rerere.enabled=false', '-c', 'commit.gpgsign=false', '-c', 'core.hooksPath=/dev/null', '-c', 'user.name=downstream-sim', '-c', 'user.email=downstream-sim@example.invalid'];
/** The environment without the variables a git hook sets, so each call acts on the repository of its `cwd`. */
const gitEnv = (): NodeJS.ProcessEnv => {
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
  const exercises = join(dir, 'data', 'exercises.json');
  const written = new Map<string, string>([
    ['instance/spotter.config.json', `${JSON.stringify(SIM_CONFIG, null, 2)}\n`],
    ['instance/logo.svg', SIM_LOGO],
    ['data/exercises.json', setCues(readFileSync(exercises, 'utf8'), SIM_EXERCISE_ID, SIM_CUES)],
  ]);
  for (const [path, text] of written) writeFileSync(join(dir, path), text);
  // -f: the template's .gitignore lists the instance files; a deployment keeps them with `git add -f` (instance/README.md).
  git(dir, ['add', '-f', ...DOWNSTREAM_FILES]);
  git(dir, ['commit', '--no-verify', '-m', 'downstream: own name, theme, operator facts, logo and one cue']);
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
    const merged = readFileSync(join(dir, path), 'utf8');
    // The template may edit other exercises: the patched file only has to keep the deployment's cues.
    if (path === 'data/exercises.json') errors.push(...patchKept(merged));
    else if (merged !== text) errors.push(`error: the merge changed ${path} without a conflict: a template change rewrote a file the deployment owns`);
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

/** Runs a command in the merged tree with its output shown; false when it failed. */
function step(dir: string, label: string, command: string, args: string[]): boolean {
  const started = performance.now();
  group(label);
  const result = spawnSync(command, args, { cwd: dir, stdio: 'inherit', env: { ...process.env, SPOTTER_NO_DOTENV: '1', HUSKY: '0' } });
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

function main(): void {
  const { values } = parseArgs({ options: { tag: { type: 'string' }, keep: { type: 'boolean', default: false } } });
  const started = performance.now();
  const repo = git(process.cwd(), ['rev-parse', '--show-toplevel']);
  const tree = (rev: string): string[] => git(repo, ['ls-tree', '-r', '--name-only', rev]).split('\n');
  let baseFiles: string[] | null = null;
  try {
    baseFiles = tree('HEAD^');
  } catch (error) {
    console.log(`note: HEAD has no parent to tell a deployment from the template; running (${(error as Error).message.split('\n')[0]})`);
  }
  const surface = surfaceDecision(baseFiles, tree('HEAD'));
  if (surface.action === 'skip') {
    console.log(`skip: the base tracks ${surface.files.join(', ')}: a deployment, not the template; the simulation checks template changes only`);
    return;
  }
  if (surface.action === 'fail') {
    console.error(`error: this change tracks ${surface.files.join(', ')}: files a deployment owns; the template must not track them (docs/customization-surface.md)`);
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
    console.log(`downstream-sim: ${tag} + own config, logo and one cue, merging HEAD ${head.slice(0, 12)} in ${dir}`);
    const merged = simulateMerge(repo, tag, head, dir);
    if (!merged.ok) {
      errors = merged.errors;
    } else {
      console.log(`ok    merge: no conflicts, ${merged.templateFiles} files changed by the template since ${tag} (${merged.tagCommit.slice(0, 12)})`);
      const steps: [string, string, string[]][] = [
        ['npm ci', 'npm', ['ci', '--no-audit', '--no-fund']],
        ['frontend build', 'npm', ['run', 'build', '-w', 'frontend']],
        ['bundle budget', 'npm', ['run', 'check:budget']],
        ['exercise bank', 'npm', ['run', 'validate:exercises']],
      ];
      for (const [label, command, args] of steps) {
        if (!step(dir, label, command, args)) {
          errors.push(`error: ${label} failed on the merged tree`);
          break;
        }
        if (label === 'frontend build') errors.push(...manifestName(dir));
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
